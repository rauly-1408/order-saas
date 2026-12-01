const token = document.querySelector("#token");
const store = document.querySelector("#store");
const status = document.querySelector("#status");
document.querySelector("form").addEventListener("submit", async event => {
  event.preventDefault();
  try {
    await window.nora.configure(token.value.trim(), store.value.trim());
    token.value = "";
    status.textContent = "Configuración guardada. Comprueba el estado en Configuración → Impresoras.";
  } catch (error) {
    status.textContent = error.message;
  }
});
