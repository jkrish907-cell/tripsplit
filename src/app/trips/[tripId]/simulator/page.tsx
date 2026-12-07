import { SimulatorView } from "./simulator-view";

// Loads live trip data and browser-local scenarios in the client, so it isn't "instant".
export const instant = false;

export default function Page() {
  return <SimulatorView />;
}
