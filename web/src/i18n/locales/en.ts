/** English resources. Flat keys; shape must match zh-CN exactly. */
import zhCN from "./zh-CN";

const en = {
  "nav.chat": "Chat",
  "nav.knowledge": "Knowledge",
  "chat.empty": "Start your first message",
  "chat.tool_call": "Calling tool {{name}}",
  "chat.thinking": "Thinking…",
  "chat.use_rag": "Knowledge retrieval",
  "chat.input_placeholder": "Type a message, press Enter to send…",
  "chat.stop": "Stop",
  "chat.send": "Send",
  "knowledge.upload": "Upload",
  "knowledge.processing": "Processing…",
  "knowledge.delete": "Delete",
  "knowledge.empty": "No documents yet — upload your first file",
  "knowledge.col.filename": "Filename",
  "knowledge.col.chunks": "Chunks",
  "knowledge.col.uploaded_at": "Uploaded at",
  "knowledge.request_failed": "Request failed: HTTP {{status}}",
  "workspace.switch": "Switch workspace",
  "workspace.new": "New workspace",
  "auth.login": "Sign in",
  "auth.loginDesc": "Enter your username and password to continue",
  "auth.loginSubmit": "Sign in",
  "auth.loginFailed": "Login failed — check your username and password",
  "auth.register": "Register",
  "auth.registerDesc": "Create an account to use Lore",
  "auth.registerDisabled": "Registration is not open yet",
  "auth.username": "Username",
  "auth.password": "Password",
  "auth.logout": "Log out",
  "auth.noAccount": "No account yet?",
  "auth.haveAccount": "Already have an account?",
} satisfies Record<keyof typeof zhCN, string>;

export default en;
