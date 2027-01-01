import { forkTodaySearch } from "@t3tools/client-runtime/state/fork-today";
import { createFileRoute } from "@tanstack/react-router";
import { TodayPage } from "../components/today/TodayPage";

// fork: today
export const Route = createFileRoute("/_chat/bots/today")({
  validateSearch: forkTodaySearch,
  component: () => <TodayPage {...Route.useSearch()} />,
});
