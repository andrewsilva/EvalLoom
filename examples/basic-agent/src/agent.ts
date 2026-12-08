import type { EvalLoomClient } from '@evalloom/sdk';

export interface SupportTicket {
  ticketId: string;
  customerEmail: string;
  subject: string;
  body: string;
  simulateCrmFailure?: boolean;
}

export interface TriageResult {
  ticketId: string;
  priority: 'low' | 'medium' | 'high';
  category: 'billing' | 'technical' | 'general';
  draftReply: string;
  usedFallbackModel: boolean;
}

export async function runSupportTriageAgent(
  client: EvalLoomClient,
  ticket: SupportTicket
): Promise<TriageResult> {
  return client.trace(
    {
      name: 'support.triage.run',
      input: {
        ticketId: ticket.ticketId,
        customerEmail: ticket.customerEmail,
        subject: ticket.subject,
        body: ticket.body,
      },
      metadata: {
        ticketId: ticket.ticketId,
        channel: 'email',
      },
    },
    async (rootSpan) => {
      // 1. Read-only CRM lookup tool call
      const customer = await client.toolSpan(
        {
          name: 'crm.lookup_customer',
          toolName: 'crm.lookup_customer',
          sideEffectHint: 'read_only',
          input: { customerEmail: ticket.customerEmail },
        },
        async (toolSpan) => {
          if (ticket.simulateCrmFailure) {
            toolSpan.setRetryCount(2);
            const error = new Error(`CRM timeout while looking up ${ticket.customerEmail}`);
            toolSpan.recordError(error, { retryable: true });
            throw error;
          }

          const profile = {
            tier: 'enterprise',
            openTickets: 2,
            region: 'us-east',
          };
          toolSpan.setOutput(profile);
          return profile;
        }
      );

      // 2. Local Ollama model for fast low-cost intent classification ($0 cloud cost)
      const classification = await client.llmSpan(
        {
          name: 'ollama.classify_ticket',
          provider: 'ollama',
          model: 'llama3.2',
          input: { subject: ticket.subject, body: ticket.body },
        },
        async (llmSpan) => {
          const text = `${ticket.subject} ${ticket.body}`.toLowerCase();
          const category: TriageResult['category'] = text.includes('invoice')
            ? 'billing'
            : text.includes('error') || text.includes('500')
              ? 'technical'
              : 'general';
          const priority: TriageResult['priority'] =
            customer.tier === 'enterprise' || category === 'technical' ? 'high' : 'medium';

          llmSpan.setUsage({ inputTokens: 180, outputTokens: 28, cachedInputTokens: 0 });
          const result = { category, priority };
          llmSpan.setOutput(result);
          return result;
        }
      );

      // 3. Cloud LLM drafting tailored response
      const draftReply = await client.llmSpan(
        {
          name: 'openai.draft_reply',
          provider: 'openai',
          model: 'gpt-4o-mini',
          input: {
            customerTier: customer.tier,
            category: classification.category,
            priority: classification.priority,
            body: ticket.body,
          },
        },
        async (llmSpan) => {
          const reply = `Hello! We prioritized your ${classification.category} request (${ticket.ticketId}) as ${classification.priority} priority and routed it to a specialist.`;
          llmSpan.setUsage({ inputTokens: 420, outputTokens: 96, cachedInputTokens: 64 });
          llmSpan.setOutput({ reply });
          return reply;
        }
      );

      // 4. Mutating tool call to persist draft reply
      await client.toolSpan(
        {
          name: 'helpdesk.save_draft',
          toolName: 'helpdesk.save_draft',
          sideEffectHint: 'mutating',
          input: { ticketId: ticket.ticketId, replyLength: draftReply.length },
        },
        async (toolSpan) => {
          toolSpan.setOutput({ saved: true, draftId: `draft-${ticket.ticketId}` });
        }
      );

      const finalResult: TriageResult = {
        ticketId: ticket.ticketId,
        priority: classification.priority,
        category: classification.category,
        draftReply,
        usedFallbackModel: false,
      };
      rootSpan.setOutput(finalResult);
      return finalResult;
    }
  );
}
