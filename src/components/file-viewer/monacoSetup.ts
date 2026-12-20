import type { Monaco } from '@monaco-editor/react'

const FILE_VIEWER_THEME = 'terminay-file-viewer-dark'
const FILE_VIEWER_LIGHT_THEME = 'terminay-file-viewer-light'

type SyntaxPalette = {
  text: string
  name: string
  attribute: string
  string: string
  punctuation: string
  keyword: string
  number: string
  comment: string
}

// Mirrors the Preview palette (`--file-syntax-*` in fileViewer.css) for each
// appearance, so switching between Preview and Text does not recolour a file.
const DARK_SYNTAX: SyntaxPalette = {
  text: 'dce2f0',
  name: '7cc7ff',
  attribute: 'c792ea',
  string: 'c7e88d',
  punctuation: 'a5abb7',
  keyword: 'ff8f70',
  number: 'f7c46c',
  comment: '6b7787',
}

const LIGHT_SYNTAX: SyntaxPalette = {
  text: '262a31',
  name: '06537e',
  attribute: '5a2477',
  string: '5a7a1d',
  punctuation: '515965',
  keyword: 'bb281e',
  number: 'a4550a',
  comment: '6e7480',
}

function syntaxRules(palette: SyntaxPalette) {
  return [
    { token: '', foreground: palette.text },
    { token: 'identifier', foreground: palette.text },
    { token: 'type.identifier', foreground: palette.text },
    { token: 'key', foreground: palette.name },
    { token: 'key.yaml', foreground: palette.name },
    { token: 'type', foreground: palette.name },
    { token: 'type.yaml', foreground: palette.name },
    { token: 'tag', foreground: palette.name },
    { token: 'attribute.name', foreground: palette.attribute },
    { token: 'attribute.value', foreground: palette.string },
    { token: 'string.key.json', foreground: palette.name },
    { token: 'string.value.json', foreground: palette.string },
    { token: 'delimiter', foreground: palette.punctuation },
    { token: 'delimiter.yaml', foreground: palette.punctuation },
    { token: 'operators', foreground: palette.punctuation },
    { token: 'operators.yaml', foreground: palette.punctuation },
    { token: 'string', foreground: palette.string },
    { token: 'string.yaml', foreground: palette.string },
    { token: 'regexp', foreground: palette.string },
    { token: 'keyword', foreground: palette.keyword },
    { token: 'keyword.yaml', foreground: palette.keyword },
    { token: 'number', foreground: palette.number },
    { token: 'number.yaml', foreground: palette.number },
    { token: 'comment', foreground: palette.comment },
    { token: 'comment.yaml', foreground: palette.comment },
  ]
}
let didDefineTheme = false

export function configureFileViewerMonaco(monaco: Monaco) {
  if (!monaco.languages.getLanguages().some((language: { id: string }) => language.id === 'yaml')) {
    monaco.languages.register({
      id: 'yaml',
      aliases: ['YAML', 'yaml', 'YML', 'yml'],
      extensions: ['.yaml', '.yml'],
      mimetypes: ['application/x-yaml', 'text/yaml', 'text/x-yaml'],
    })
  }

  monaco.languages.setLanguageConfiguration('yaml', {
    comments: {
      lineComment: '#',
    },
    brackets: [
      ['{', '}'],
      ['[', ']'],
    ],
    autoClosingPairs: [
      { open: '{', close: '}' },
      { open: '[', close: ']' },
      { open: '"', close: '"' },
      { open: '\'', close: '\'' },
    ],
    surroundingPairs: [
      { open: '{', close: '}' },
      { open: '[', close: ']' },
      { open: '"', close: '"' },
      { open: '\'', close: '\'' },
    ],
  })

  monaco.languages.setMonarchTokensProvider('yaml', {
    tokenPostfix: '.yaml',
    brackets: [
      { open: '{', close: '}', token: 'delimiter.bracket' },
      { open: '[', close: ']', token: 'delimiter.square' },
    ],
    tokenizer: {
      root: [
        [/^\s*#.*$/, 'comment'],
        [/^(\s*)(-\s*)([^:#\n][^:#\n]*?)(:)(?=\s|$)/, ['white', 'delimiter', 'type', 'delimiter']],
        [/^(\s*)([^:#\n][^:#\n]*?)(:)(?=\s|$)/, ['white', 'type', 'delimiter']],
        [/#.*$/, 'comment'],
        [/"([^"\\]|\\.)*$/, 'string.invalid'],
        [/'[^']*'/, 'string'],
        [/"([^"\\]|\\.)*"/, 'string'],
        [/\b(?:true|false|yes|no|on|off|null|~)\b/i, 'keyword'],
        [/-?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?/i, 'number'],
        [/[{}[\],]/, 'delimiter'],
        [/[-?|>]/, 'delimiter'],
      ],
    },
  })

  // JSON highlighting is a tokenizer here, not Monaco's JSON language service,
  // so no JSON worker is bundled or started.
  if (!monaco.languages.getLanguages().some((language: { id: string }) => language.id === 'json')) {
    monaco.languages.register({
      id: 'json',
      aliases: ['JSON', 'json'],
      extensions: ['.json', '.jsonc', '.babelrc', '.eslintrc', '.prettierrc'],
      mimetypes: ['application/json'],
    })
  }
  monaco.languages.setLanguageConfiguration('json', {
    comments: { lineComment: '//', blockComment: ['/*', '*/'] },
    brackets: [
      ['{', '}'],
      ['[', ']'],
    ],
    autoClosingPairs: [
      { open: '{', close: '}' },
      { open: '[', close: ']' },
      { open: '"', close: '"', notIn: ['string'] },
    ],
  })
  monaco.languages.setMonarchTokensProvider('json', {
    tokenPostfix: '.json',
    tokenizer: {
      root: [
        [/"(?:[^"\\]|\\.)*"(?=\s*:)/, 'key'],
        [/"(?:[^"\\]|\\.)*"/, 'string'],
        [/-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/, 'number'],
        [/\b(?:true|false|null)\b/, 'keyword'],
        [/[{}\[\]]/, '@brackets'],
        [/[,:]/, 'delimiter'],
        [/\/\/.*$/, 'comment'],
        [/\/\*/, 'comment', '@comment'],
        [/\s+/, 'white'],
      ],
      comment: [
        [/[^/*]+/, 'comment'],
        [/\*\//, 'comment', '@pop'],
        [/[/*]/, 'comment'],
      ],
    },
  })

  if (!didDefineTheme) {
    didDefineTheme = true
    monaco.editor.defineTheme(FILE_VIEWER_THEME, {
      base: 'vs-dark',
      inherit: true,
      rules: syntaxRules(DARK_SYNTAX),
      // The editor sits on the panel surface (`--tds-app`), not vs-dark grey.
      colors: {
        'editor.background': '#0d1014',
        'editor.foreground': '#dce2f0',
        'editorGutter.background': '#0d1014',
        'editorStickyScroll.background': '#0d1014',
        'editorLineNumber.foreground': '#dce2f040',
        'editorLineNumber.activeForeground': '#dce2f0a6',
        'editor.lineHighlightBackground': '#ffffff08',
        'editor.lineHighlightBorder': '#00000000',
        'editor.selectionBackground': '#57b7ff40',
        'editor.inactiveSelectionBackground': '#57b7ff26',
        'editorCursor.foreground': '#dce2f0',
        'editorIndentGuide.background1': '#ffffff0a',
        'editorIndentGuide.activeBackground1': '#ffffff1f',
        'editorWidget.background': '#15191f',
        'editorWidget.border': '#ffffff14',
        'editorHoverWidget.background': '#15191f',
        'editorHoverWidget.border': '#ffffff14',
        'editorOverviewRuler.border': '#00000000',
        'scrollbar.shadow': '#00000000',
        'scrollbarSlider.background': '#ffffff14',
        'scrollbarSlider.hoverBackground': '#ffffff26',
        'scrollbarSlider.activeBackground': '#ffffff33',
      },
    })
    // The design system's light set: `--tds-app` ground, `--tds-text` ink,
    // `--tds-overlay` widgets and `--tds-info` selection.
    monaco.editor.defineTheme(FILE_VIEWER_LIGHT_THEME, {
      base: 'vs',
      inherit: true,
      rules: syntaxRules(LIGHT_SYNTAX),
      colors: {
        'editor.background': '#eceef2',
        'editor.foreground': '#262a31',
        'editorGutter.background': '#eceef2',
        'editorStickyScroll.background': '#eceef2',
        'editorLineNumber.foreground': '#262a3159',
        'editorLineNumber.activeForeground': '#262a31b3',
        'editor.lineHighlightBackground': '#1013180a',
        'editor.lineHighlightBorder': '#00000000',
        'editor.selectionBackground': '#0369a133',
        'editor.inactiveSelectionBackground': '#0369a11f',
        'editorCursor.foreground': '#262a31',
        'editorIndentGuide.background1': '#10131814',
        'editorIndentGuide.activeBackground1': '#10131833',
        'editorWidget.background': '#ffffff',
        'editorWidget.border': '#b8bec9',
        'editorHoverWidget.background': '#ffffff',
        'editorHoverWidget.border': '#b8bec9',
        'editorOverviewRuler.border': '#00000000',
        'scrollbar.shadow': '#00000000',
        'scrollbarSlider.background': '#59616e52',
        'scrollbarSlider.hoverBackground': '#59616e8c',
        'scrollbarSlider.activeBackground': '#59616eb3',
      },
    })
  }
}

/** The Monaco theme for the window's appearance. */
export function fileViewerMonacoTheme(appearance: 'dark' | 'light'): string {
  return appearance === 'light' ? FILE_VIEWER_LIGHT_THEME : FILE_VIEWER_THEME
}

export { FILE_VIEWER_LIGHT_THEME, FILE_VIEWER_THEME }
