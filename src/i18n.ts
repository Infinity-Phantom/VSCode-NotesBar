export type Locale = 'en' | 'zh-cn';

export const APP_NAME = 'NotesBar';

export interface Messages {
  heading: string;
  openFileLabel: string;
  openFileTitle: string;
  workspaceSelectAriaLabel: string;
  workspacePlaceholder: string;
  pathTitle: string;
  loadDiskLabel: string;
  keepMineLabel: string;
  editorAriaLabel: string;
  bulletHint: string;
  status: {
    connecting: string;
    disabled: string;
    loading: string;
    idle: string;
    synced: string;
    saved: string;
    dirty: string;
    saving: string;
    retryFallback: string;
    conflict: string;
    switching: string;
    retry: string;
  };
  placeholders: {
    noWorkspace: string;
    default: string;
  };
  conflict: {
    modified: string;
    deleted: string;
  };
  host: {
    saveBeforeSwitchFailed: string;
    readFailed: string;
    noWorkspaceFolder: string;
    saveFailed: string;
    readDiskFailed: string;
    openNeedsWorkspace: string;
    openReadOnly: string;
    openDeletedConflict: string;
    openFileFailed: string;
  };
}

const EN: Messages = {
  heading: 'Workspace Notes',
  openFileLabel: 'Open file',
  openFileTitle: 'Open the note file in the editor',
  workspaceSelectAriaLabel: 'Choose the workspace folder to sync',
  workspacePlaceholder: 'No workspace open',
  pathTitle: 'Where the note is saved automatically',
  loadDiskLabel: 'Load disk version',
  keepMineLabel: 'Keep my text',
  editorAriaLabel: 'Workspace note',
  bulletHint: 'Enter adds a bullet · Backspace at line start removes it',
  status: {
    connecting: 'Connecting…',
    disabled: 'Editing disabled',
    loading: 'Loading…',
    idle: 'Start typing to autosave',
    synced: 'Synced with workspace',
    saved: 'Autosaved',
    dirty: 'Waiting to autosave…',
    saving: 'Saving…',
    retryFallback: 'Something went wrong. Try again.',
    conflict: 'File conflict needs attention',
    switching: 'Switching workspace…',
    retry: 'Retry',
  },
  placeholders: {
    noWorkspace:
      'Open a workspace folder to start taking notes.\nNotesBar only saves inside a workspace.',
    default: 'Write your workspace notes here…\nYour text is autosaved to .vscode/notes.md.',
  },
  conflict: {
    modified: 'The note file was changed outside NotesBar. Choose which version to keep.',
    deleted: 'The note file was deleted outside NotesBar. Choose which version to restore.',
  },
  host: {
    saveBeforeSwitchFailed: 'Could not save notes before switching workspace: {error}',
    readFailed: 'Could not read the note file: {error}',
    noWorkspaceFolder: 'No workspace folder is available.',
    saveFailed: 'Could not save: {error}',
    readDiskFailed: 'Could not read the note file from disk: {error}',
    openNeedsWorkspace: 'Open a workspace folder first.',
    openReadOnly: 'The note file cannot be read. Select Retry in the NotesBar panel first.',
    openDeletedConflict:
      'The note file was deleted from disk. Choose which version to keep in the NotesBar panel first.',
    openFileFailed: 'Could not open the note file: {error}',
  },
};

const ZH_CN: Messages = {
  heading: '工作区笔记',
  openFileLabel: '打开文件',
  openFileTitle: '在编辑器中打开笔记文件',
  workspaceSelectAriaLabel: '选择要同步的工作区文件夹',
  workspacePlaceholder: '未打开工作区',
  pathTitle: '笔记自动保存位置',
  loadDiskLabel: '载入磁盘版本',
  keepMineLabel: '保留我的内容',
  editorAriaLabel: '工作区笔记',
  bulletHint: 'Enter 新建项目符号 · 行首 Backspace 可删除',
  status: {
    connecting: '正在连接…',
    disabled: '输入已禁用',
    loading: '正在读取…',
    idle: '开始输入后自动保存',
    synced: '已与工作区同步',
    saved: '已自动保存',
    dirty: '等待自动保存…',
    saving: '正在保存…',
    retryFallback: '操作失败，请重试',
    conflict: '文件冲突待处理',
    switching: '正在切换工作区…',
    retry: '重试',
  },
  placeholders: {
    noWorkspace: '请先打开一个工作区文件夹，再开始记录。\nNotesBar 只会在工作区内保存内容。',
    default: '在这里记录工作区笔记…\n内容会自动保存到 .vscode/notes.md。',
  },
  conflict: {
    modified: '磁盘上的笔记文件已在外部修改。请选择要保留的版本。',
    deleted: '磁盘上的笔记文件已被删除。请选择要恢复哪个版本。',
  },
  host: {
    saveBeforeSwitchFailed: '切换工作区前保存笔记失败：{error}',
    readFailed: '无法读取笔记文件：{error}',
    noWorkspaceFolder: '没有可用的工作区文件夹。',
    saveFailed: '保存失败：{error}',
    readDiskFailed: '无法读取磁盘上的笔记：{error}',
    openNeedsWorkspace: '请先打开一个工作区文件夹。',
    openReadOnly: '无法读取笔记文件，请先在面板中点击“重试”。',
    openDeletedConflict: '磁盘上的笔记文件已被删除，请先在面板中选择保留哪个版本。',
    openFileFailed: '无法打开笔记文件：{error}',
  },
};

export function resolveLocale(language: string | undefined): Locale {
  return language?.toLowerCase().startsWith('zh') ? 'zh-cn' : 'en';
}

export function htmlLanguageTag(locale: Locale): string {
  return locale === 'zh-cn' ? 'zh-CN' : 'en';
}

export function getMessages(locale: Locale): Messages {
  return locale === 'zh-cn' ? ZH_CN : EN;
}

export function formatMessage(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}
