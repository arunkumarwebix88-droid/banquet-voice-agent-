import { FunctionDeclaration, GoogleGenAI, Type } from '@google/genai';
import {
  buildExecutiveSystemInstruction,
  executeAgentAction,
  type AgentActionExecution,
} from './banquetEngine.ts';
import type { VoiceLanguage } from '../types/banquet.ts';

export const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

export const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

export const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

export const LIVE_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'check_availability',
    description:
      'Checks real database availability for a requested event date (YYYY-MM-DD) and slot (Full Day, Day, or Evening). Always call this before confirming any date.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        eventDate: { type: Type.STRING, description: 'Target date in YYYY-MM-DD format.' },
        slotType: { type: Type.STRING, description: 'Full Day, Day, or Evening.' },
      },
      required: ['eventDate'],
    },
  },
  {
    name: 'get_hall_packages_and_pricing',
    description:
      'Fetches authoritative hall capacity, facilities, active banquet packages, per-plate rates, and calculates total estimate for guestCount.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        eventType: { type: Type.STRING, description: 'Wedding, Reception, Corporate, Engagement, or Birthday.' },
        guestCount: { type: Type.INTEGER, description: 'Estimated number of guests.' },
      },
    },
  },
  {
    name: 'share_hall_photos_whatsapp',
    description: 'Shares hall interior, mandap, catering, or courtyard photos to the customer via WhatsApp and on screen.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        phone: { type: Type.STRING, description: 'Customer WhatsApp phone number.' },
        customerName: { type: Type.STRING, description: 'Customer name.' },
        category: { type: Type.STRING, description: 'Optional category: Ballroom, Wedding Decor, Catering, Courtyard.' },
      },
    },
  },
  {
    name: 'send_package_pdf_whatsapp',
    description: 'Sends package details and menu brochure PDF to the customer via WhatsApp and provides a download link.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        phone: { type: Type.STRING, description: 'Customer WhatsApp phone number.' },
        customerName: { type: Type.STRING, description: 'Customer name.' },
        packageName: { type: Type.STRING, description: 'Optional package name.' },
      },
    },
  },
  {
    name: 'create_booking_enquiry',
    description: 'Logs a new booking enquiry in CRM and notifies customer and admin via WhatsApp.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        customerName: { type: Type.STRING },
        phone: { type: Type.STRING },
        eventType: { type: Type.STRING },
        eventDate: { type: Type.STRING, description: 'YYYY-MM-DD' },
        guestCount: { type: Type.INTEGER },
        packageName: { type: Type.STRING },
        notes: { type: Type.STRING },
      },
      required: ['customerName', 'phone', 'eventType', 'guestCount'],
    },
  },
  {
    name: 'hold_booking_slot',
    description: 'Places a 24-hour Tentative Hold on an available date and slot. Fails if slot conflicts.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        customerName: { type: Type.STRING },
        phone: { type: Type.STRING },
        eventType: { type: Type.STRING },
        eventDate: { type: Type.STRING, description: 'YYYY-MM-DD' },
        slotType: { type: Type.STRING, description: 'Full Day, Day, or Evening.' },
        guestCount: { type: Type.INTEGER },
        packageName: { type: Type.STRING },
      },
      required: ['customerName', 'phone', 'eventDate', 'eventType', 'guestCount'],
    },
  },
  {
    name: 'schedule_site_visit',
    description: 'Schedules a hall tour / site visit appointment and creates a reminder.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        customerName: { type: Type.STRING },
        phone: { type: Type.STRING },
        visitDate: { type: Type.STRING, description: 'YYYY-MM-DD' },
        visitTime: { type: Type.STRING, description: 'e.g. 04:30 PM' },
        eventType: { type: Type.STRING },
        notes: { type: Type.STRING },
      },
      required: ['customerName', 'phone', 'visitDate', 'visitTime'],
    },
  },
  {
    name: 'reschedule_site_visit',
    description: 'Reschedules an existing site visit appointment for a customer.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        phone: { type: Type.STRING },
        newVisitDate: { type: Type.STRING, description: 'YYYY-MM-DD' },
        newVisitTime: { type: Type.STRING },
      },
      required: ['phone', 'newVisitDate', 'newVisitTime'],
    },
  },
  {
    name: 'update_customer_details',
    description: 'Updates customer contact, preferred date, guest count, or notes in CRM.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        phone: { type: Type.STRING },
        customerName: { type: Type.STRING },
        eventType: { type: Type.STRING },
        preferredDate: { type: Type.STRING },
        guestCount: { type: Type.INTEGER },
        notes: { type: Type.STRING },
      },
      required: ['phone'],
    },
  },
  {
    name: 'create_followup_reminder',
    description: 'Schedules an automated WhatsApp or call follow-up reminder.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        customerName: { type: Type.STRING },
        phone: { type: Type.STRING },
        dueDate: { type: Type.STRING, description: 'YYYY-MM-DD' },
        channel: { type: Type.STRING, description: 'WhatsApp, Call, or Email' },
        message: { type: Type.STRING },
      },
      required: ['customerName', 'phone', 'dueDate', 'message'],
    },
  },
  {
    name: 'transfer_to_human',
    description: 'Escalates conversation to the human Banquet Manager and alerts admin on WhatsApp.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        customerName: { type: Type.STRING },
        phone: { type: Type.STRING },
        reason: { type: Type.STRING },
      },
      required: ['reason'],
    },
  },
];

function toInteractionTools() {
  const mapType = (t: Type): string => {
    switch (t) {
      case Type.INTEGER:
        return 'integer';
      case Type.NUMBER:
        return 'number';
      case Type.BOOLEAN:
        return 'boolean';
      case Type.ARRAY:
        return 'array';
      case Type.OBJECT:
        return 'object';
      default:
        return 'string';
    }
  };

  return LIVE_TOOL_DECLARATIONS.map((fn) => {
    const props: Record<string, { type: string; description?: string }> = {};
    const rawProps = fn.parameters?.properties || {};
    for (const [k, v] of Object.entries(rawProps)) {
      props[k] = {
        type: mapType(v.type as Type),
        description: v.description,
      };
    }
    return {
      type: 'function' as const,
      name: fn.name,
      description: fn.description || '',
      parameters: {
        type: 'object' as const,
        properties: props,
        required: fn.parameters?.required || [],
      },
    };
  });
}

export async function runTextAgentTurn(params: {
  message: string;
  previousInteractionId?: string;
  language: VoiceLanguage;
  source: 'Voice Agent' | 'WhatsApp';
  customerHint?: { name?: string; phone?: string };
}): Promise<{
  reply: string;
  interactionId: string;
  actions: AgentActionExecution[];
}> {
  const tools = toInteractionTools();
  const sysInstruction = `${buildExecutiveSystemInstruction(params.language)}
${params.customerHint?.phone ? `Known Customer Phone: ${params.customerHint.phone}` : ''}
${params.customerHint?.name ? `Known Customer Name: ${params.customerHint.name}` : ''}`;

  const actions: AgentActionExecution[] = [];

  let current = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    input: params.message,
    ...(params.previousInteractionId ? { previous_interaction_id: params.previousInteractionId } : {}),
    system_instruction: sysInstruction,
    tools,
    generation_config: { thinking_level: 'low' },
  });

  // Execute up to 4 sequential tool-call rounds
  for (let round = 0; round < 4; round++) {
    const calls = (current.steps ?? []).filter(
      (step): step is Extract<typeof step, { type: 'function_call' }> => step.type === 'function_call'
    );
    if (calls.length === 0) break;

    const resultSteps = await Promise.all(
      calls.map(async (call) => {
        const executed = await executeAgentAction(
          call.name,
          (call.arguments || {}) as Record<string, unknown>,
          { source: params.source, language: params.language }
        );
        actions.push(executed);
        return {
          type: 'function_result' as const,
          call_id: call.id,
          name: call.name,
          result: JSON.stringify(executed.result),
        };
      })
    );

    current = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      previous_interaction_id: current.id,
      input: resultSteps,
      system_instruction: sysInstruction,
      tools,
      generation_config: { thinking_level: 'low' },
    });
  }

  return {
    reply: current.output_text?.trim() || 'Namaste! How may I assist you with your banquet event?',
    interactionId: current.id,
    actions,
  };
}

export async function summarizeVoiceTranscript(params: {
  transcript: Array<{ speaker: string; text: string }>;
  actionsTaken: string[];
}): Promise<{ summary: string; outcome: string }> {
  if (params.transcript.length === 0) {
    return {
      summary: 'Brief voice session with no spoken transcript recorded.',
      outcome: 'Dropped / No Input',
    };
  }
  try {
    const textBlock = params.transcript.map((t) => `${t.speaker}: ${t.text}`).join('\n');
    const resp = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: `Summarize this banquet hall sales call in 1-2 crisp sentences and provide a short 2-4 word outcome label.\nActions executed: ${params.actionsTaken.join(', ') || 'None'}\nTranscript:\n${textBlock}`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string' },
            outcome: { type: 'string' },
          },
          required: ['summary', 'outcome'],
        },
      },
      generation_config: { thinking_level: 'low' },
    });
    const parsed = JSON.parse(resp.output_text || '{}');
    return {
      summary: parsed.summary || 'Customer spoke with AI Voice Executive about banquet hall booking.',
      outcome: parsed.outcome || 'Information Shared',
    };
  } catch {
    return {
      summary: `Customer spoke with AI Voice Executive (${params.transcript.length} turns). Actions: ${params.actionsTaken.join(', ') || 'Q&A'}.`,
      outcome: params.actionsTaken.length > 0 ? 'Action Completed' : 'Enquiry Answered',
    };
  }
}
