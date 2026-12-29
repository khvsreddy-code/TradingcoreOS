export type CoreSpiritCopilotDraftPayload = {
  success?: boolean;
  error?: string;
  source: string;
  summary?: string;
  assumptions?: string[];
  tests?: string[];
  backtestScenarios?: Array<{ name: string; setup: string; expected: string }>;
  diff?: string;
  draftArtifact?: Record<string, unknown>;
  repairAttempts?: number;
  safetyReview?: Record<string, unknown>;
  analysisOnly?: boolean;
  validation?: { valid?: boolean; analysisOnly?: boolean; artifactHash?: string | null; diagnostics?: Array<{ severity: string; message: string; line?: number; column?: number; start?: number; end?: number; code?: string }> };
};

export async function readCoreSpiritCopilotResponse(
  response: Response,
  onEvent: (event: string, data: Record<string, unknown>) => void,
): Promise<CoreSpiritCopilotDraftPayload | null> {
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/event-stream')) {
    return await response.json().catch(() => null) as CoreSpiritCopilotDraftPayload | null;
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Streaming response body is unavailable.');
  const decoder = new TextDecoder();
  let buffer = '';
  let completed: CoreSpiritCopilotDraftPayload | null = null;
  const consumeFrame = (frame: string) => {
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of frame.split(/\r?\n/)) {
      if (line.startsWith('event:')) eventName = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
    }
    if (!dataLines.length) return;
    let data: Record<string, unknown>;
    try { data = JSON.parse(dataLines.join('\n')) as Record<string, unknown>; }
    catch { throw new Error('CoreSpirit Copilot sent an invalid streaming event.'); }
    if (eventName === 'error') throw new Error(typeof data.error === 'string' ? data.error : 'CoreSpirit Copilot stream failed.');
    if (eventName === 'complete') completed = data as unknown as CoreSpiritCopilotDraftPayload;
    onEvent(eventName, data);
  };
  while (true) {
    const result = await reader.read();
    buffer += decoder.decode(result.value, { stream: !result.done });
    let boundary = buffer.indexOf('\n\n');
    while (boundary >= 0) {
      consumeFrame(buffer.slice(0, boundary).replace(/\r$/, ''));
      buffer = buffer.slice(boundary + 2);
      boundary = buffer.indexOf('\n\n');
    }
    if (result.done) break;
  }
  if (buffer.trim()) consumeFrame(buffer);
  return completed;
}
