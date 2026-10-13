import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import { Legal } from "./App.jsx";
import App from "./App.jsx";
import "./styles.css";

registerSW({ immediate: true });
createRoot(document.getElementById("root")).render(
  ["/terms", "/privacy"].includes(location.pathname) ? <Legal /> : <App />,
);
