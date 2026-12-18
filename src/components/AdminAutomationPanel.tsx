import React, { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  MessageCircle,
  Send,
  Settings2,
  Webhook,
} from 'lucide-react';
import { useFirebase } from './FirebaseContext.tsx';
import type { AdminSettings, VoiceLanguage } from '../types/banquet.ts';

export function AdminAutomationPanel({ mode }: { mode: 'automation' | 'settings' }) {
  const { snapshot, envStatus, saveSettings, getIdToken, refreshAdminData } = useFirebase();

  const [simPhone, setSimPhone] = useState('+91 98111 22334');
  const [simName, setSimName] = useState('Karan Mehta');
  const [simMessage, setSimMessage] = useState(
    'Hi, mujhe next month 300 guests ki wedding ke liye hall booking price aur availability jaanni hai.'
  );
  const [simLoading, setSimLoading] = useState(false);
  const [simResult, setSimResult] = useState<{
    reply: string;
    voiceLink: string;
    actions: Array<{ name: string; result: Record<string, unknown> }>;
  } | null>(null);

  const [outPhone, setOutPhone] = useState('');
  const [outName, setOutName] = useState('');
  const [outType, setOutType] = useState<'text' | 'image' | 'document'>('text');
  const [outBody, setOutBody] = useState('');
  const [outMediaUrl, setOutMediaUrl] = useState('/src/assets/images/banquet_grand_hall_1797577339666.jpg');
  const [outStatus, setOutStatus] = useState('');

  const [n8nTestStatus, setN8nTestStatus] = useState('');
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const [settingsForm, setSettingsForm] = useState<AdminSettings>(snapshot.adminSettings);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSavedMsg, setSettingsSavedMsg] = useState('');

  const appOrigin = envStatus.appUrl || window.location.origin;
  const whatsappWebhookUrl = `${appOrigin}/api/webhooks/whatsapp`;
  const n8nInboundUrl = `${appOrigin}/api/webhooks/n8n`;

  const handleSimulateInbound = async (e: React.FormEvent) => {
    e.preventDefault();
    setSimLoading(true);
    setSimResult(null);
    try {
      const token = await getIdToken();
      const resp = await fetch('/api/admin/whatsapp/simulate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          phone: simPhone,
          customerName: simName,
          message: simMessage,
          language: settingsForm.defaultLanguage,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Simulation failed');
      setSimResult(data);
      await refreshAdminData();
    } catch (err) {
      setOutStatus(err instanceof Error ? err.message : 'Unable to run WhatsApp simulation');
    } finally {
      setSimLoading(false);
    }
  };

  const handleSendWhatsApp = async (e: React.FormEvent) => {
    e.preventDefault();
    setOutStatus('Sending...');
    try {
      const token = await getIdToken();
      const resp = await fetch('/api/admin/whatsapp/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          phone: outPhone,
          customerName: outName || 'Guest',
          messageType: outType,
          body: outBody,
          mediaUrl: outType === 'text' ? undefined : outMediaUrl,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Send failed');
      setOutStatus(
        data.message?.status === 'delivered'
          ? 'Delivered via WhatsApp Cloud API.'
          : 'Message queued in WhatsApp log (add WHATSAPP_ACCESS_TOKEN in Secrets for live Meta delivery).'
      );
      setOutBody('');
      await refreshAdminData();
    } catch (err) {
      setOutStatus(err instanceof Error ? err.message : 'Failed to send message');
    }
  };

  const handleTestN8n = async () => {
    setN8nTestStatus('Testing...');
    try {
      const token = await getIdToken();
      const resp = await fetch('/api/admin/n8n/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ sampleEvent: 'n8n_health_check' }),
      });
      const data = await resp.json();
      setN8nTestStatus(
        data.dispatched
          ? `Connected! n8n responded HTTP ${data.status}.`
          : `Not dispatched: ${data.reason || data.error || 'Configure N8N_WEBHOOK_URL'}`
      );
    } catch {
      setN8nTestStatus('Failed to reach n8n endpoint.');
    }
  };

  const downloadN8nWorkflow = () => {
    const workflow = {
      name: `${snapshot.hallProfile.name} - WhatsApp & Voice CRM Automation`,
      nodes: [
        {
          name: 'Banquet Event Webhook Trigger',
          type: 'n8n-nodes-base.webhook',
          parameters: { path: 'banquet-crm-events', httpMethod: 'POST' },
        },
        {
          name: 'Route by Event Type',
          type: 'n8n-nodes-base.switch',
          parameters: {
            value1: '={{$json.eventType}}',
            rules: [
              { value2: 'new_booking_enquiry' },
              { value2: 'slot_tentative_hold' },
              { value2: 'site_visit_scheduled' },
              { value2: 'voice_session_completed' },
            ],
          },
        },
        {
          name: 'Trigger Banquet Follow-Up Reminder',
          type: 'n8n-nodes-base.httpRequest',
          parameters: {
            url: n8nInboundUrl,
            method: 'POST',
            jsonParameters: true,
            bodyParametersJson:
              '={"action":"send_whatsapp","payload":{"phone":"={{$json.payload.booking.phone}}","message":"Reminder from Imperial Crown Banquet"}}',
          },
        },
      ],
    };
    const blob = new Blob([JSON.stringify(workflow, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'banquet-n8n-workflow.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsSavedMsg('');
    try {
      await saveSettings(settingsForm);
      setSettingsSavedMsg('Settings saved to Firestore and synced with AI Voice Executive.');
    } finally {
      setSavingSettings(false);
    }
  };

  if (mode === 'settings') {
    return (
      <div className="space-y-6 max-w-3xl">
        <div className="bg-white border border-slate-200 rounded-2xl p-6">
          <div className="flex items-center gap-2 mb-4">
            <Settings2 className="w-5 h-5 text-blue-900" />
            <h2 className="text-lg font-semibold text-slate-900">
              AI Executive & Integration Preferences
            </h2>
          </div>

          <form onSubmit={handleSaveSettings} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  AI Executive Persona Name
                </label>
                <input
                  type="text"
                  value={settingsForm.aiPersonaName}
                  onChange={(e) =>
                    setSettingsForm((s) => ({ ...s, aiPersonaName: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Default Voice
                </label>
                <select
                  value={settingsForm.aiVoiceName}
                  onChange={(e) =>
                    setSettingsForm((s) => ({ ...s, aiVoiceName: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
                >
                  <option value="Kore">Kore (Warm Female)</option>
                  <option value="Zephyr">Zephyr (Bright Female)</option>
                  <option value="Puck">Puck (Friendly Male)</option>
                  <option value="Charon">Charon (Executive Male)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Default Conversation Language
                </label>
                <select
                  value={settingsForm.defaultLanguage}
                  onChange={(e) =>
                    setSettingsForm((s) => ({
                      ...s,
                      defaultLanguage: e.target.value as VoiceLanguage,
                    }))
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
                >
                  <option value="Hinglish">Hinglish</option>
                  <option value="Hindi">Hindi</option>
                  <option value="English">English</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  WhatsApp Display Number
                </label>
                <input
                  type="text"
                  value={settingsForm.whatsappDisplayNumber}
                  onChange={(e) =>
                    setSettingsForm((s) => ({ ...s, whatsappDisplayNumber: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                n8n Outbound Webhook URL (Optional override)
              </label>
              <input
                type="url"
                value={settingsForm.n8nWebhookUrl}
                onChange={(e) =>
                  setSettingsForm((s) => ({ ...s, n8nWebhookUrl: e.target.value }))
                }
                placeholder="https://your-n8n-instance.com/webhook/banquet-crm"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
              />
            </div>

            <div className="space-y-2 pt-2">
              <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsForm.autoSendBrochure}
                  onChange={(e) =>
                    setSettingsForm((s) => ({ ...s, autoSendBrochure: e.target.checked }))
                  }
                  className="rounded border-slate-300 text-blue-900"
                />
                <span>Automatically attach brochure PDF link on new enquiries</span>
              </label>
              <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsForm.notifyAdminOnEnquiry}
                  onChange={(e) =>
                    setSettingsForm((s) => ({ ...s, notifyAdminOnEnquiry: e.target.checked }))
                  }
                  className="rounded border-slate-300 text-blue-900"
                />
                <span>Send instant WhatsApp alert to Admin on new enquiry, hold, or call summary</span>
              </label>
            </div>

            {settingsSavedMsg && (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                {settingsSavedMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={savingSettings}
              className="px-5 py-2.5 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-sm font-semibold transition-colors"
            >
              {savingSettings ? 'Saving...' : 'Save Settings'}
            </button>
          </form>
        </div>

        {/* Secrets Checklist */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
          <h3 className="text-base font-semibold text-slate-900">Backend Environment Configuration</h3>
          <p className="text-xs text-slate-600">
            Credentials are stored strictly on the backend via AI Studio Secrets and never exposed to the browser.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div className="font-semibold text-slate-900">Gemini Voice & AI</div>
              <div className="text-slate-600 mt-1">
                {envStatus.geminiConfigured ? 'Configured & Ready' : 'Missing GEMINI_API_KEY'}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div className="font-semibold text-slate-900">WhatsApp Cloud API</div>
              <div className="text-slate-600 mt-1">
                {envStatus.whatsappConfigured ? 'Connected (Live Meta Graph)' : 'Queue Mode (Set WHATSAPP_ACCESS_TOKEN)'}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div className="font-semibold text-slate-900">n8n Automation</div>
              <div className="text-slate-600 mt-1">
                {envStatus.n8nConfigured ? 'Webhook Active' : 'Optional (Set N8N_WEBHOOK_URL)'}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Webhook Endpoints + n8n Export */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <MessageCircle className="w-5 h-5 text-emerald-700" />
              <h2 className="text-base font-semibold text-slate-900">
                WhatsApp Cloud API Webhook (Auto AI Reply + Voice Link)
              </h2>
            </div>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Point your Meta WhatsApp Business webhook callback URL here. Anyone who messages your WhatsApp number receives an instant Hindi/Hinglish/English AI executive reply plus a tap-to-talk Voice Agent link.
          </p>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={whatsappWebhookUrl}
              className="flex-1 px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
            />
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(whatsappWebhookUrl);
                setCopiedWebhook(true);
                setTimeout(() => setCopiedWebhook(false), 1800);
              }}
              className="px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{copiedWebhook ? 'Copied' : 'Copy URL'}</span>
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Webhook className="w-5 h-5 text-blue-900" />
              <h2 className="text-base font-semibold text-slate-900">n8n Workflow Automation</h2>
            </div>
            <button
              type="button"
              onClick={downloadN8nWorkflow}
              className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export n8n JSON</span>
            </button>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Inbound n8n triggers can call <span className="font-mono text-slate-800">{n8nInboundUrl}</span> to dispatch automated follow-ups, booking confirmations, and reminders.
          </p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleTestN8n}
              className="px-4 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              Test n8n Dispatch
            </button>
            {n8nTestStatus && <span className="text-xs text-slate-600">{n8nTestStatus}</span>}
          </div>
        </div>
      </div>

      {/* Live Inbound WhatsApp AI Simulator + Manual Outbound Sender */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div>
            <p className="text-xs font-medium text-amber-700 mb-0.5">Live Pipeline Test</p>
            <h3 className="text-base font-semibold text-slate-900">
              Simulate Incoming Customer WhatsApp Message
            </h3>
          </div>
          <form onSubmit={handleSimulateInbound} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                value={simName}
                onChange={(e) => setSimName(e.target.value)}
                placeholder="Customer Name"
                className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
                required
              />
              <input
                type="text"
                value={simPhone}
                onChange={(e) => setSimPhone(e.target.value)}
                placeholder="+91..."
                className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 tabular-nums"
                required
              />
            </div>
            <textarea
              rows={2}
              value={simMessage}
              onChange={(e) => setSimMessage(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
              required
            />
            <button
              type="submit"
              disabled={simLoading}
              className="px-4 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{simLoading ? 'Running AI Executive...' : 'Run Inbound WhatsApp + AI Reply'}</span>
            </button>
          </form>

          {simResult && (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2 text-xs text-slate-800">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-900">
                <CheckCircle2 className="w-4 h-4" />
                <span>AI WhatsApp Reply & Voice Link Generated</span>
              </div>
              <p className="whitespace-pre-line text-slate-700">{simResult.reply}</p>
              <a
                href={simResult.voiceLink}
                target="_blank"
                rel="noreferrer"
                className="inline-block font-semibold text-blue-900 underline"
              >
                Open Customer Voice Link
              </a>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div>
            <p className="text-xs font-medium text-amber-700 mb-0.5">Direct Dispatch</p>
            <h3 className="text-base font-semibold text-slate-900">
              Send WhatsApp Message / Photo / Brochure PDF
            </h3>
          </div>
          <form onSubmit={handleSendWhatsApp} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                value={outPhone}
                onChange={(e) => setOutPhone(e.target.value)}
                placeholder="Customer Phone (+91...)"
                className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 tabular-nums"
                required
              />
              <select
                value={outType}
                onChange={(e) => setOutType(e.target.value as 'text' | 'image' | 'document')}
                className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
              >
                <option value="text">Text Message</option>
                <option value="image">Hall Photo (Image)</option>
                <option value="document">Brochure / Menu PDF</option>
              </select>
            </div>
            {outType !== 'text' && (
              <input
                type="text"
                value={outMediaUrl}
                onChange={(e) => setOutMediaUrl(e.target.value)}
                placeholder="Asset URL"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
              />
            )}
            <textarea
              rows={2}
              value={outBody}
              onChange={(e) => setOutBody(e.target.value)}
              placeholder="Write WhatsApp caption or message..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50"
              required
            />
            <div className="flex items-center gap-3">
              <button
                type="submit"
                className="px-4 py-2.5 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send via WhatsApp</span>
              </button>
              {outStatus && <span className="text-xs text-slate-600">{outStatus}</span>}
            </div>
          </form>
        </div>
      </div>

      {/* WhatsApp Message Log */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h3 className="text-base font-semibold text-slate-900">WhatsApp Conversation Log</h3>
        </div>
        <div className="divide-y divide-slate-100 max-h-[380px] overflow-y-auto">
          {snapshot.whatsappMessages.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">No WhatsApp messages logged yet.</div>
          ) : (
            snapshot.whatsappMessages.map((m) => (
              <div key={m.id} className="px-6 py-3.5 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-xs text-slate-500 mb-0.5 tabular-nums">
                    <span className="font-semibold text-slate-900">{m.customerName}</span> · {m.phone} ·{' '}
                    <span className={m.direction === 'inbound' ? 'text-blue-800 font-medium' : 'text-emerald-700 font-medium'}>
                      {m.direction === 'inbound' ? 'Inbound' : 'Outbound'}
                    </span>{' '}
                    · {m.messageType}
                  </div>
                  <p className="text-sm text-slate-700 whitespace-pre-line">{m.body}</p>
                </div>
                <div className="text-right shrink-0 text-xs text-slate-400 tabular-nums">
                  <div>{m.status}</div>
                  <div>{new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
