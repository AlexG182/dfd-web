// Tipos mínimos de la API de acceso a archivos (Chrome/Edge). En otros navegadores no existe.
interface FilePickerType { description: string; accept: Record<string, `.${string}`[]> }
interface Window {
  showOpenFilePicker?: (opts?: { types?: FilePickerType[] }) => Promise<FileSystemFileHandle[]>;
  showSaveFilePicker?: (opts?: { suggestedName?: string; types?: FilePickerType[] }) => Promise<FileSystemFileHandle>;
}
