import { GoogleGenAI } from '@google/genai';

let cachedClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

export interface SanitizedFinancialSummary {
  currency: string;
  monthlyIncome: number;
  monthlyExpenses: number;
  availableBalance: number;
  totalSavings: number;
  monthlyEmiCommitments: number;
  monthlySubscriptionCommitments: number;
  outstandingLoanBalance: number;
  upcomingPaymentsTotal: number;
  financialHealthScore: number;
  topExpenseCategories: Array<{ category: string; amount: number }>;
  exceededBudgets: Array<{ name: string; utilization: number }>;
  ruleBasedInsights: string[];
}

export async function generateFinancialSummaryExplanation(
  summary: SanitizedFinancialSummary,
  userQuestion?: string
): Promise<{ explanation: string; model: string }> {
  const ai = getAiClient();
  if (!ai) {
    throw new Error('AI summary service is currently unavailable because GEMINI_API_KEY is not configured.');
  }

  const systemInstruction = [
    'You are an educational financial summary explainer inside the VALUEGUARDS personal finance platform.',
    'STRICT RULES:',
    '1. Base every figure strictly on the provided aggregated JSON summary. NEVER invent transactions, accounts, or balances.',
    '2. Clearly distinguish recorded actuals from any forward-looking estimates or illustrative suggestions.',
    '3. Keep the tone calm, analytical, mature, and concise (3-5 short paragraphs or structured points, under 220 words).',
    '4. End with one short plain sentence noting that this is educational commentary based on recorded data, not certified financial advice.',
  ].join('\n');

  const prompt = [
    'Aggregated user financial summary (no PII):',
    JSON.stringify(summary, null, 2),
    userQuestion ? `Specific focus requested by user: ${userQuestion}` : 'Provide a clear executive explanation of the user’s current financial standing and 2-3 practical areas to watch.',
  ].join('\n\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction,
    },
  });

  const text = response.text?.trim();
  if (!text) {
    throw new Error('The AI service returned an empty explanation.');
  }

  return {
    explanation: text,
    model: 'gemini-4-hydrogen',
  };
}
