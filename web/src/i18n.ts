/** i18n:zh/en 双语资源与初始化(语言持久化于 localStorage["lore-lang"])。 */
import i18next from "i18next";

const ZH = {
  "app.tabs.chat": "聊天",
  "app.tabs.knowledge": "知识库",
  "chat.empty": "开始你的第一条消息",
  "chat.tool_call": "调用工具 {{name}}",
  "chat.thinking": "正在思考…",
  "chat.use_rag": "知识库检索",
  "chat.input_placeholder": "输入消息，回车发送…",
  "chat.stop": "停止",
  "chat.send": "发送",
  "knowledge.upload": "上传",
  "knowledge.processing": "处理中…",
  "knowledge.delete": "删除",
  "knowledge.empty": "暂无文档，请上传第一个文件",
  "knowledge.col.filename": "文件名",
  "knowledge.col.chunks": "分块数",
  "knowledge.col.uploaded_at": "上传时间",
  "knowledge.request_failed": "请求失败: HTTP {{status}}",
  "workspace.switch": "切换工作区",
  "workspace.new": "新建工作区",
} as const;

// 形状必须与 ZH 完全一致:缺键/多键都会在此报错
const EN = {
  "app.tabs.chat": "Chat",
  "app.tabs.knowledge": "Knowledge",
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
} satisfies Record<keyof typeof ZH, string>;

void i18next.init({
  lng: localStorage.getItem("lore-lang") ?? "zh-CN",
  fallbackLng: "zh-CN",
  keySeparator: false, // key 为平铺的 "a.b.c" 字符串
  resources: {
    "zh-CN": { translation: ZH },
    en: { translation: EN },
  },
});

export default i18next;
