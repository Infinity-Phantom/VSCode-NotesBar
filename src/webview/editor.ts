import { Editor, Extension } from '@tiptap/core';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import { Markdown } from '@tiptap/markdown';
import { TextSelection } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';

export interface NotesEditorOptions {
  element: HTMLElement;
  initialMarkdown: string;
  isBulletOnNewLineEnabled: () => boolean;
  onUpdate: (markdown: string) => void;
  onFocusChange: (focused: boolean) => void;
  onBlur: () => void;
}

export interface NotesEditorHandle {
  getMarkdown(): string;
  setMarkdown(markdown: string, force?: boolean): void;
  setEditable(editable: boolean): void;
  setAriaLabel(label: string): void;
  isEmpty(): boolean;
  isFocused(): boolean;
  destroy(): void;
}

/**
 * A Tiptap editor that renders Markdown as editable rich content.
 *
 * Pressing Enter is intercepted by default so that a new bulleted line is
 * created from any paragraph or heading. Code blocks, ordered lists, and task
 * lists keep their native Enter behavior because those structures have their
 * own continuation semantics. Backspace at the start of a bullet item lifts
 * the item to a paragraph, which is how a bullet is removed.
 */
export function createNotesEditor(options: NotesEditorOptions): NotesEditorHandle {
  let applyingHostContent = false;

  const editor = new Editor({
    element: options.element,
    extensions: [
      StarterKit.configure({
        link: { openOnClick: false },
        trailingNode: false,
      }),
      createBulletOnEnterExtension(options.isBulletOnNewLineEnabled),
      Markdown.configure({ markedOptions: { gfm: true } }),
      TaskList,
      TaskItem.configure({ nested: true }),
      TableKit.configure({ table: { resizable: false } }),
    ],
    content: options.initialMarkdown,
    contentType: 'markdown',
    editorProps: {
      attributes: {
        class: 'notesbar-prose',
        role: 'textbox',
        'aria-multiline': 'true',
      },
    },
    onUpdate: ({ editor: currentEditor }) => {
      if (applyingHostContent) {
        return;
      }
      options.onUpdate(currentEditor.getMarkdown());
    },
    onFocus: () => options.onFocusChange(true),
    onBlur: () => {
      options.onFocusChange(false);
      options.onBlur();
    },
  });

  return {
    getMarkdown: () => editor.getMarkdown(),
    setMarkdown: (markdown: string, force = false) => {
      if (!force && editor.getMarkdown() === markdown) {
        return;
      }
      applyingHostContent = true;
      try {
        editor.commands.setContent(markdown, {
          contentType: 'markdown',
          emitUpdate: false,
        });
      } finally {
        applyingHostContent = false;
      }
    },
    setEditable: (editable: boolean) => {
      if (editor.isEditable !== editable) {
        editor.setEditable(editable, false);
      }
    },
    setAriaLabel: (label: string) => {
      editor.view.dom.setAttribute('aria-label', label);
    },
    isEmpty: () => editor.isEmpty,
    isFocused: () => editor.isFocused,
    destroy: () => editor.destroy(),
  };
}

function createBulletOnEnterExtension(
  isEnabled: () => boolean,
): Extension<Record<string, never>, Record<string, never>> {
  return Extension.create<Record<string, never>, Record<string, never>>({
    name: 'notesBarBulletOnEnter',
    priority: 1000,
    addKeyboardShortcuts() {
      return {
        Enter: () => {
          const editor = this.editor;
          if (!isEnabled()) {
            return false;
          }
          if (editor.isActive('codeBlock') || editor.isActive('table')) {
            return false;
          }
          if (editor.isActive('bulletList')) {
            return enterBulletList(editor);
          }
          if (editor.isActive('orderedList') || editor.isActive('taskList')) {
            return false;
          }
          if (editor.isActive('paragraph') || editor.isActive('heading')) {
            const selection = editor.state.selection;
            if (
              selection.empty &&
              editor.isActive('paragraph') &&
              selection.$from.parent.content.size === 0 &&
              editor.chain().focus().toggleBulletList().run()
            ) {
              return true;
            }

            const chain = editor.chain().focus();
            if (!selection.empty) {
              chain.deleteSelection();
            }
            return chain.splitBlock().toggleBulletList().run();
          }
          return false;
        },
      };
    },
  });
}

function enterBulletList(editor: Editor): boolean {
  if (editor.can().splitListItem('listItem')) {
    return editor.chain().focus().splitListItem('listItem').run();
  }

  const { state, view } = editor;
  const { selection } = state;
  const { $from } = selection;

  if (!selection.empty) {
    return false;
  }

  let listDepth = -1;
  for (let depth = $from.depth; depth >= 1; depth -= 1) {
    if ($from.node(depth).type.name === 'bulletList') {
      listDepth = depth;
      break;
    }
  }
  if (listDepth < 1) {
    return false;
  }

  const itemDepth = listDepth + 1;
  if (
    $from.node(itemDepth).type.name !== 'listItem' ||
    $from.parent.type.name !== 'paragraph' ||
    $from.parent.content.size !== 0 ||
    $from.index(itemDepth) !== 0 ||
    $from.node(itemDepth).childCount !== 1
  ) {
    return false;
  }

  const itemType = state.schema.nodes.listItem;
  const paragraphType = state.schema.nodes.paragraph;
  if (!itemType || !paragraphType) {
    return false;
  }
  const newItem = itemType.createAndFill(null, paragraphType.createAndFill());
  if (!newItem) {
    return false;
  }

  const insertPos = $from.after(itemDepth);
  const transaction = state.tr.insert(insertPos, newItem);
  transaction.setSelection(TextSelection.near(transaction.doc.resolve(insertPos + 2)));
  view.dispatch(transaction.scrollIntoView());
  return true;
}
