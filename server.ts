import 'dotenv/config';
import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { WebSocketServer, WebSocket } from 'ws';
import { LiveServerMessage, Modality } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import {
  ackPendingSyncEvents,
  buildExecutiveSystemInstruction,
  checkDateAvailability,
  consumePendingSyncEvents,
  dispatchN8nWebhook,
  executeAgentAction,
  getFullSnapshot,
  getPublicCatalog,
  logInboundWhatsAppMessage,
  renderBrochureHtml,
  saveVoiceSessionRecord,
  sendWhatsAppMessage,
  syncSnapshotFromFirestore,
} from './src/server/banquetEngine.ts';
import {
  ai,
  audioAi,
  LIVE_TOOL_DECLARATIONS,
  liveAi,
  runTextAgentTurn,
  summarizeVoiceTranscript,
} from './src/server/aiTools.ts';
import type { TranscriptLine, VoiceLanguage } from './src/types/banquet.ts';

const PORT = 3000;
const ADMIN_EMAIL = 'arunkumarwebix88@gmail.com';

function loadFirebaseWebApiKey(): string {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
      return String(cfg.apiKey || '');
    }
  } catch {
    // ignore
  }
  return '';
}

const FIREBASE_WEB_API_KEY = loadFirebaseWebApiKey();

async function verifyAdminRequest(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Missing Authorization Bearer token' });
    return;
  }
  if (!FIREBASE_WEB_API_KEY) {
    res.status(500).json({ error: 'Firebase configuration missing on server' });
    return;
  }
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token }),
      }
    );
    if (!resp.ok) {
      res.status(401).json({ error: 'Invalid or expired Firebase ID token' });
      return;
    }
    const data = (await resp.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    if (!user || !user.emailVerified || user.email?.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
      res.status(403).json({ error: 'Verified admin account required' });
      return;
    }
    (req as express.Request & { adminUser?: { uid: string; email: string } }).adminUser = {
      uid: user.localId || '',
      email: user.email || '',
    };
    next();
  } catch {
    res.status(401).json({ error: 'Token verification failed' });
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  app.get('/api/public/catalog', (_req, res) => {
    res.json(getPublicCatalog());
  });

  app.get('/api/public/check-availability', (req, res) => {
    const date = String(req.query.date || '');
    const slotType = (String(req.query.slotType || 'Full Day') as 'Full Day' | 'Day' | 'Evening');
    res.json(checkDateAvailability(date, slotType));
  });

  app.get('/api/brochures/:id', (req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(renderBrochureHtml(req.params.id));
  });

  // Text / Quick-Prompt AI Executive endpoint (uses Gemini Interactions API + real CRM actions)
  app.post('/api/voice/text-turn', async (req, res) => {
    try {
      const { message, previousInteractionId, language, customerName, phone } = req.body || {};
      if (!message || typeof message !== 'string') {
        res.status(400).json({ error: 'Message text is required' });
        return;
      }
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({ error: 'GEMINI_API_KEY is not configured in Secrets.' });
        return;
      }
      const lang: VoiceLanguage = ['Hindi', 'Hinglish', 'English'].includes(language)
        ? language
        : 'Hinglish';
      const result = await runTextAgentTurn({
        message: message.slice(0, 1500),
        previousInteractionId: typeof previousInteractionId === 'string' ? previousInteractionId : undefined,
        language: lang,
        source: 'Voice Agent',
        customerHint: {
          name: typeof customerName === 'string' ? customerName : undefined,
          phone: typeof phone === 'string' ? phone : undefined,
        },
      });
      res.json(result);
    } catch (err) {
      console.error('Text turn error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to process AI executive turn',
      });
    }
  });

  // Text-to-Speech endpoint (gemini-3.8-flash-lite-tts) for natural Hindi/Hinglish/English audio playback
  app.post('/api/voice/tts', async (req, res) => {
    try {
      const { text, voice } = req.body || {};
      if (!text || typeof text !== 'string') {
        res.status(400).json({ error: 'Text is required for TTS' });
        return;
      }
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({ error: 'GEMINI_API_KEY is not configured.' });
        return;
      }
      const allowedVoices = ['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir'];
      const chosenVoice = allowedVoices.includes(voice) ? voice : 'Kore';
      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: text.slice(0, 800),
            annotations: [
              {
                type: 'speech_metadata',
                style: 'Warm, natural, friendly Indian hospitality sales executive',
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ voice: chosenVoice }],
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'TTS model returned no audio data' });
        return;
      }
      res.json({
        audioBase64: audio.data,
        mimeType: audio.mime_type || 'audio/wav',
      });
    } catch (err) {
      console.error('TTS error:', err);
      res.status(500).json({ error: err instanceof Error ? err.message : 'TTS generation failed' });
    }
  });

  // Save completed voice call session + notify admin & n8n
  app.post('/api/voice/session-complete', async (req, res) => {
    try {
      const { customerName, phone, language, durationSeconds, transcript, actionsTaken, transferredToHuman } =
        req.body || {};
      const cleanTranscript: TranscriptLine[] = Array.isArray(transcript)
        ? transcript.slice(-100).map((t) => ({
            speaker: t.speaker === 'customer' ? 'customer' : 'agent',
            text: String(t.text || '').slice(0, 600),
            timestamp: String(t.timestamp || '00:00'),
          }))
        : [];
      const cleanActions: string[] = Array.isArray(actionsTaken)
        ? actionsTaken.slice(0, 30).map((a) => String(a))
        : [];
      const lang: VoiceLanguage = ['Hindi', 'Hinglish', 'English'].includes(language)
        ? language
        : 'Hinglish';

      const { summary, outcome } = await summarizeVoiceTranscript({
        transcript: cleanTranscript,
        actionsTaken: cleanActions,
      });

      const saved = await saveVoiceSessionRecord({
        customerName: typeof customerName === 'string' ? customerName : 'Web Visitor',
        phone: typeof phone === 'string' ? phone : '',
        language: lang,
        durationSeconds: Number(durationSeconds || 0),
        summary,
        outcome,
        transcript: cleanTranscript,
        actionsTaken: cleanActions,
        transferredToHuman: Boolean(transferredToHuman),
      });

      res.json({ session: saved });
    } catch (err) {
      console.error('Session save error:', err);
      res.status(500).json({ error: 'Failed to save voice session' });
    }
  });

  // Meta WhatsApp Cloud API Webhook Verification
  app.get('/api/webhooks/whatsapp', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const expectedToken = process.env.WHATSAPP_VERIFY_TOKEN;
    if (mode === 'subscribe' && expectedToken && token === expectedToken) {
      res.status(200).send(challenge);
      return;
    }
    res.sendStatus(403);
  });

  // Meta WhatsApp Cloud API Inbound Message Handler
  app.post('/api/webhooks/whatsapp', async (req, res) => {
    res.sendStatus(200);
    try {
      const entry = req.body?.entry?.[0];
      const changes = entry?.changes?.[0];
      const value = changes?.value;
      const msg = value?.messages?.[0];
      if (!msg) return;

      const phone = `+${String(msg.from || '').replace(/^\+/, '')}`;
      const customerName = String(value?.contacts?.[0]?.profile?.name || 'WhatsApp Guest');
      let bodyText = '';

      if (msg.type === 'text') {
        bodyText = String(msg.text?.body || '');
      } else if (msg.type === 'audio' && msg.audio?.id && process.env.WHATSAPP_ACCESS_TOKEN) {
        // Optional audio transcription if Meta media ID is sent
        bodyText = '[Customer sent a WhatsApp voice note asking about banquet booking]';
      } else {
        bodyText = `[Customer sent ${msg.type || 'message'}]`;
      }

      if (!bodyText) return;
      logInboundWhatsAppMessage(phone, customerName, bodyText, msg.type === 'audio' ? 'audio' : 'text');

      const hostBase = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
      const voiceLink = `${hostBase}/?view=voice&phone=${encodeURIComponent(phone)}&name=${encodeURIComponent(customerName)}`;

      const aiResp = await runTextAgentTurn({
        message: bodyText,
        language: 'Hinglish',
        source: 'WhatsApp',
        customerHint: { name: customerName, phone },
      });

      const fullReply = `${aiResp.reply}\n\nSpeak directly with our AI Voice Executive anytime: ${voiceLink}`;
      await sendWhatsAppMessage({
        phone,
        customerName,
        messageType: 'text',
        body: fullReply,
      });
      await dispatchN8nWebhook('whatsapp_inbound_handled', {
        phone,
        customerName,
        inbound: bodyText,
        reply: fullReply,
        actions: aiResp.actions.map((a) => a.name),
      });
    } catch (err) {
      console.error('WhatsApp webhook processing error:', err);
    }
  });

  // n8n Inbound Automation Trigger Endpoint
  app.post('/api/webhooks/n8n', async (req, res) => {
    const secret = process.env.N8N_WEBHOOK_SECRET;
    if (secret && req.headers['x-webhook-secret'] !== secret) {
      res.status(403).json({ error: 'Invalid n8n webhook secret' });
      return;
    }
    try {
      const { action, payload } = req.body || {};
      if (action === 'send_whatsapp' && payload?.phone && payload?.message) {
        const sent = await sendWhatsAppMessage({
          phone: String(payload.phone),
          customerName: String(payload.customerName || 'Guest'),
          messageType: 'text',
          body: String(payload.message),
        });
        res.json({ ok: true, message: sent });
        return;
      }
      if (action && typeof action === 'string') {
        const executed = await executeAgentAction(action, payload || {}, {
          source: 'WhatsApp',
          language: 'Hinglish',
        });
        res.json({ ok: true, executed });
        return;
      }
      res.status(400).json({ error: 'Missing automation action' });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'n8n webhook error' });
    }
  });

  // Authenticated Admin APIs
  app.get('/api/admin/snapshot', verifyAdminRequest, (_req, res) => {
    res.json({
      snapshot: getFullSnapshot(),
      pendingSyncEvents: consumePendingSyncEvents(),
      envStatus: {
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
        whatsappConfigured: Boolean(
          process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
        ),
        n8nConfigured: Boolean(process.env.N8N_WEBHOOK_URL || getFullSnapshot().adminSettings.n8nWebhookUrl),
        appUrl: process.env.APP_URL || '',
      },
    });
  });

  app.post('/api/admin/sync-ack', verifyAdminRequest, (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
    ackPendingSyncEvents(ids);
    res.json({ ok: true });
  });

  app.post('/api/admin/sync-state', verifyAdminRequest, (req, res) => {
    if (req.body && typeof req.body === 'object') {
      syncSnapshotFromFirestore(req.body);
    }
    res.json({ ok: true });
  });

  app.post('/api/admin/whatsapp/simulate', verifyAdminRequest, async (req, res) => {
    try {
      const { phone, customerName, message, language } = req.body || {};
      if (!phone || !message) {
        res.status(400).json({ error: 'phone and message are required' });
        return;
      }
      logInboundWhatsAppMessage(String(phone), String(customerName || 'WhatsApp Guest'), String(message));
      const lang: VoiceLanguage = ['Hindi', 'Hinglish', 'English'].includes(language)
        ? language
        : 'Hinglish';
      const hostBase = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
      const voiceLink = `${hostBase}/?view=voice&phone=${encodeURIComponent(String(phone))}&name=${encodeURIComponent(String(customerName || 'Guest'))}`;

      const aiResp = await runTextAgentTurn({
        message: String(message),
        language: lang,
        source: 'WhatsApp',
        customerHint: { name: String(customerName || 'Guest'), phone: String(phone) },
      });

      const replyWithVoice = `${aiResp.reply}\n\nTalk live with our AI Voice Executive: ${voiceLink}`;
      const outbound = await sendWhatsAppMessage({
        phone: String(phone),
        customerName: String(customerName || 'Guest'),
        messageType: 'text',
        body: replyWithVoice,
      });

      res.json({
        ok: true,
        reply: replyWithVoice,
        voiceLink,
        actions: aiResp.actions,
        outbound,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Simulation failed' });
    }
  });

  app.post('/api/admin/whatsapp/send', verifyAdminRequest, async (req, res) => {
    const { phone, customerName, messageType, body, mediaUrl } = req.body || {};
    if (!phone || !body) {
      res.status(400).json({ error: 'phone and body are required' });
      return;
    }
    const sent = await sendWhatsAppMessage({
      phone: String(phone),
      customerName: String(customerName || 'Guest'),
      messageType: messageType === 'image' || messageType === 'document' ? messageType : 'text',
      body: String(body),
      mediaUrl: mediaUrl ? String(mediaUrl) : undefined,
    });
    res.json({ ok: true, message: sent });
  });

  app.post('/api/admin/n8n/test', verifyAdminRequest, async (req, res) => {
    const result = await dispatchN8nWebhook('test_connection', {
      triggeredBy: 'Admin Panel',
      sampleHall: getFullSnapshot().hallProfile.name,
      ...(req.body || {}),
    });
    res.json(result);
  });

  const server = http.createServer(app);

  // Real-time Bidirectional Audio WebSocket for Gemini Live Voice Agent (/ws/voice)
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url || '/', `http://${request.headers.host}`);
    if (url.pathname === '/ws/voice') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  wss.on('connection', async (clientWs: WebSocket, req: http.IncomingMessage) => {
    const url = new URL(req.url || '/ws/voice', `http://${req.headers.host}`);
    const langParam = url.searchParams.get('lang') || 'Hinglish';
    const language: VoiceLanguage = ['Hindi', 'Hinglish', 'English'].includes(langParam)
      ? (langParam as VoiceLanguage)
      : 'Hinglish';
    const voiceParam = url.searchParams.get('voice') || getFullSnapshot().adminSettings.aiVoiceName || 'Kore';
    const allowedVoices = ['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir'];
    const voiceName = allowedVoices.includes(voiceParam) ? voiceParam : 'Kore';
    const customerNameHint = url.searchParams.get('name') || '';
    const phoneHint = url.searchParams.get('phone') || '';

    if (!process.env.GEMINI_API_KEY) {
      clientWs.send(JSON.stringify({ type: 'error', message: 'GEMINI_API_KEY is missing in Secrets.' }));
      clientWs.close();
      return;
    }

    const startedAt = Date.now();
    const transcript: TranscriptLine[] = [];
    const actionsTaken: string[] = [];
    let transferredToHuman = false;
    let sessionClosed = false;

    const formatElapsed = () => {
      const sec = Math.floor((Date.now() - startedAt) / 1000);
      const mm = String(Math.floor(sec / 60)).padStart(2, '0');
      const ss = String(sec % 60).padStart(2, '0');
      return `${mm}:${ss}`;
    };

    const sysPrompt = `${buildExecutiveSystemInstruction(language)}
${customerNameHint ? `Caller Name (from WhatsApp link): ${customerNameHint}` : ''}
${phoneHint ? `Caller Phone (from WhatsApp link): ${phoneHint}` : ''}
Start immediately by greeting the caller warmly in ${language} (1 short sentence) and asking how you can help with their celebration.`;

    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;

    const finalizeSession = async () => {
      if (sessionClosed) return;
      sessionClosed = true;
      try {
        liveSession?.close();
      } catch {
        // ignore
      }
      if (transcript.length > 0 || actionsTaken.length > 0) {
        const durationSeconds = Math.floor((Date.now() - startedAt) / 1000);
        const { summary, outcome } = await summarizeVoiceTranscript({ transcript, actionsTaken });
        await saveVoiceSessionRecord({
          customerName: customerNameHint || 'Voice Caller',
          phone: phoneHint,
          language,
          durationSeconds,
          summary,
          outcome,
          transcript,
          actionsTaken,
          transferredToHuman,
        });
      }
    };

    try {
      liveSession = await liveAi.live.connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName } },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          tools: [{ functionDeclarations: LIVE_TOOL_DECLARATIONS }],
          systemInstruction: sysPrompt,
        },
        callbacks: {
          onopen: () => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ type: 'ready', voiceName, language }));
            }
          },
          onmessage: async (message: LiveServerMessage) => {
            if (clientWs.readyState !== WebSocket.OPEN) return;

            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              const txt = content.inputTranscription.text.trim();
              if (txt) {
                transcript.push({ speaker: 'customer', text: txt, timestamp: formatElapsed() });
                clientWs.send(JSON.stringify({ type: 'input_transcript', text: txt }));
              }
            }
            if (content?.outputTranscription?.text) {
              const txt = content.outputTranscription.text.trim();
              if (txt) {
                transcript.push({ speaker: 'agent', text: txt, timestamp: formatElapsed() });
                clientWs.send(JSON.stringify({ type: 'output_transcript', text: txt }));
              }
            }
            if (content?.interrupted) {
              clientWs.send(JSON.stringify({ type: 'interrupted' }));
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ type: 'audio', data: part.inlineData.data }));
              }
            }

            if (message.toolCall?.functionCalls && message.toolCall.functionCalls.length > 0) {
              const functionResponses = [];
              for (const call of message.toolCall.functionCalls) {
                const fnName = call.name || '';
                actionsTaken.push(fnName);
                if (fnName === 'transfer_to_human') transferredToHuman = true;

                const executed = await executeAgentAction(
                  fnName,
                  (call.args || {}) as Record<string, unknown>,
                  { source: 'Voice Agent', language }
                );
                clientWs.send(
                  JSON.stringify({
                    type: 'action',
                    name: fnName,
                    args: executed.args,
                    result: executed.result,
                  })
                );
                functionResponses.push({
                  id: call.id,
                  name: fnName,
                  response: executed.result,
                });
              }
              liveSession?.sendToolResponse({ functionResponses });
            }
          },
          onerror: (err) => {
            console.error('Gemini Live error:', err);
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ type: 'error', message: 'Voice connection interrupted.' }));
            }
          },
          onclose: () => {
            void finalizeSession();
          },
        },
      });
    } catch (err) {
      console.error('Failed to open Gemini Live session:', err);
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(
          JSON.stringify({
            type: 'error',
            message: err instanceof Error ? err.message : 'Unable to start Gemini Live session.',
          })
        );
        clientWs.close();
      }
      return;
    }

    clientWs.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'audio' && msg.data && liveSession) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.type === 'text' && msg.text && liveSession) {
          transcript.push({ speaker: 'customer', text: String(msg.text), timestamp: formatElapsed() });
          liveSession.sendRealtimeInput({ text: String(msg.text) });
        } else if (msg.type === 'end_call') {
          await finalizeSession();
          clientWs.send(JSON.stringify({ type: 'session_saved' }));
        }
      } catch {
        // ignore malformed client frame
      }
    });

    clientWs.on('close', () => {
      void finalizeSession();
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Imperial Crown Banquet Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
