import * as vscode from 'vscode';
import { NotesViewProvider } from './notesViewProvider';
import { VIEW_ID } from './protocol';

let provider: NotesViewProvider | undefined;

export function activate(context: vscode.ExtensionContext): void {
  provider = new NotesViewProvider(context);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(NotesViewProvider.viewType, provider),
    vscode.commands.registerCommand('notesbar.open', async () => {
      // `*.focus` is the command VS Code generates for a contributed view. It reveals
      // the view in its declared container (the Secondary Side Bar) and focuses it.
      await vscode.commands.executeCommand(`${VIEW_ID}.focus`);
    }),
  );
}

export async function deactivate(): Promise<void> {
  const current = provider;
  provider = undefined;
  if (current) {
    await current.shutdown();
  }
}
