import { forkBotWireReport } from "@t3tools/contracts/forkBots";
import type {
  OrchestrationV2AppThread,
  OrchestrationV2DomainEvent,
} from "@t3tools/contracts/orchestrationV2";

/** Months of briefings and what bots told the user must not travel with every open thread's events. */
export function forkBotThreadForWire<Thread extends Pick<OrchestrationV2AppThread, "botReport">>(
  thread: Thread,
): Thread {
  const report = thread.botReport;
  return report ? { ...thread, botReport: forkBotWireReport(report) } : thread;
}

export function forkBotEventForWire(event: OrchestrationV2DomainEvent): OrchestrationV2DomainEvent {
  if (!("botReport" in event.payload) || !event.payload.botReport) return event;
  return {
    ...event,
    payload: forkBotThreadForWire(event.payload),
  } as OrchestrationV2DomainEvent;
}
