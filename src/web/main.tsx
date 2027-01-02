import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "./style.css";
import { AppRoutes } from "./routes";

const App = () => (
  <BrowserRouter>
    <AppRoutes />
  </BrowserRouter>
);
createRoot(document.getElementById("root") as HTMLElement).render(<App />);
