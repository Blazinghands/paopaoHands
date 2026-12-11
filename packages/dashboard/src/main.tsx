import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { App } from "./App"
import { captureTokenFromUrl } from "./api"
import "@fontsource-variable/noto-serif-sc"
import "./styles/app.css"

captureTokenFromUrl()

const container = document.getElementById("root")
if (container) {
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>
  )
}
