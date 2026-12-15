// Modified from https://github.com/Yash-Singh1/monaco-mermaid/blob/main/index.ts

import type * as Monaco from 'monaco-editor';

const commentRegex = /(?<!["'])%%(?![^"']*["']\)).*$/;

// Monarch 的现有规则不能直接启用 Unicode 标志，按字符范围匹配非 ASCII 标识符。
const nonAsciiLetters =
  '\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u02FF\u0370-\u037D\u037F-\u1FFF\u200C-\u200D\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD';
const letter = `[A-Za-z${nonAsciiLetters}]`;
const identifierChar = `[\\w$${nonAsciiLetters}]`;
const identifierRegex = new RegExp(`${letter}${identifierChar}*`);
const looseIdentifierRegex = new RegExp(`[-A-Z_a-z${nonAsciiLetters}]${identifierChar}*`);
const lettersRegex = new RegExp(`${letter}+`);

export const initEditor = (monacoEditor: typeof Monaco): void => {
  monacoEditor.languages.register({ id: 'mermaid' });
  type Rule = Monaco.languages.IShortMonarchLanguageRule1;
  const identifier = (cases: Record<string, string>, pattern = identifierRegex): Rule => [
    pattern,
    { cases }
  ];
  const commonKeywords = { 'title|accDescription|direction|TB|BT|RL|LR': 'keyword' };
  const c4Keywords = {
    'Person(_Ext)?': 'keyword',
    '(System|Container|Component)(Db|Queue)?(_Ext)?': 'keyword',
    'Deployment_Node|Rel|BiRel|RelIndex': 'keyword',
    'Rel_(Up|U|Down|D|Left|L|Right|R|Back)': 'keyword'
  };
  const quotedString: Rule = [/".*?"/, 'string'];
  const diagramTitle: Rule = [/(title|accDescription)(.*$)/, ['keyword', 'string']];
  const title: Rule = [/(title)(.*)/, ['keyword', 'string']];
  const comment: Rule = [commentRegex, 'comment'];
  // Monarch 按顺序匹配，原先首项为 @default 的规则始终标为变量。
  const variable: Rule = [identifierRegex, 'variable'];
  const configDirectiveHandler: Rule = [
    /^\s*%%(?={)/,
    {
      next: '@configDirective',
      nextEmbedded: 'javascript',
      token: 'string'
    }
  ];

  // Monarch 的 cases 支持以 | 分隔的关键词及整词正则，@default 必须放在最后。
  monacoEditor.languages.setMonarchTokensProvider('mermaid', {
    tokenizer: {
      c4Diagram: [
        configDirectiveHandler,
        diagramTitle,
        [/\(/, { next: 'c4DiagramParenthesis', token: 'delimiter.bracket' }],
        identifier(
          {
            ...commonKeywords,
            '(Enterprise_|System_|Container_)?Boundary': 'typeKeyword',
            'Node(_[LR])?': 'typeKeyword',
            ...c4Keywords,
            '@default': 'variable'
          },
          looseIdentifierRegex
        ),
        comment
      ],
      c4DiagramParenthesis: [
        [/,/, 'delimiter.bracket'],
        [/\)/, { next: '@pop', token: 'delimiter.bracket' }],
        [/[^),]/, 'string']
      ],
      classDiagram: [
        configDirectiveHandler,
        [/(^\s*(?:title|accDescription))(\s+.*$)/, ['keyword', 'string']],
        [
          new RegExp(`(\\*|<\\|?|o|)(--|\\.\\.)(\\*|\\|?>|o|)([\\t ]*${letter}+[\\t ]*)(:)(.*?$)`),
          ['transition', 'transition', 'transition', 'variable', 'delimiter.bracket', 'string']
        ],
        [new RegExp(`(?!class\\s)(${letter}+)(\\s+${letter}+)`), ['type', 'variable']],
        [/(\*|<\|?|o)?(--|\.\.)(\*|\|?>|o)?/, 'transition'],
        [/^\s*class\s(?!.*{)/, 'keyword'],
        identifier({
          ...commonKeywords,
          class: 'typeKeyword',
          'link|click|callback|call|href|cssClass|order': 'keyword',
          '@default': 'variable'
        }),
        comment,
        [/(<<)(.+?)(>>)/, ['delimiter.bracket', 'annotation', 'delimiter.bracket']],
        quotedString,
        [/:::/, 'transition'],
        [/:|\+|-|#|~|\*\s*$|\$\s*$|\(|\)|{|}/, 'delimiter.bracket']
      ],
      configDirective: [[/%%$/, { next: '@pop', nextEmbedded: '@pop', token: 'string' }]],
      erDiagram: [
        configDirectiveHandler,
        diagramTitle,
        [/[|}][o|](--|\.\.)[o|][{|]/, 'transition'],
        quotedString,
        [/(:)(.*?$)/, ['delimiter.bracket', 'string']],
        [/[:{}]/, 'delimiter.bracket'],
        [new RegExp(`(${letter}+)(\\s+${letter}+)`), ['type', 'variable']],
        comment,
        [looseIdentifierRegex, 'variable']
      ],
      flowchart: [
        configDirectiveHandler,
        [/[ox]?(--+|==+)[ox]/, 'transition'],
        variable,
        [/\|+.+?\|+/, 'string'],
        [/\[+(\\.+?[/\\]|\/.+?[/\\])]+/, 'string'],
        [/[>[]+[^[\]|]+?]+/, 'string'],
        [/{+.+?}+/, 'string'],
        [/\(+.+?\)+/, 'string'],
        [/-\.+->?/, 'transition'],
        [/(-[.-])([^>-][^-]+?)(-{3,}|-{2,}>|\.-+>)/, ['transition', 'string', 'transition']],
        [/(==+)([^=]+?)(={3,}|={2,}>)/, ['transition', 'string', 'transition']],
        [/<?(--+|==+)>|===+|---+/, 'transition'],
        [/:::/, 'transition'],
        [/[&;]/, 'delimiter.bracket'],
        quotedString,
        comment
      ],
      gantt: [
        configDirectiveHandler,
        title,
        [/(section)(.*)/, ['typeKeyword', 'string']],
        [/^\s*([^\n:]*?)(:)/, ['string', 'delimiter.bracket']],
        identifier({
          'title|dateFormat|axisFormat|todayMarker|section|excludes|inclusiveEndDates': 'keyword'
        }),
        comment,
        [/:/, 'delimiter.bracket']
      ],
      gitGraph: [
        configDirectiveHandler,
        [/option(?=s)/, { next: 'optionsGitGraph', token: 'typeKeyword' }],
        [/(accTitle|accDescr)(\s*:)(\s*[^\n\r]+$)/, ['keyword', 'delimiter.bracket', 'string']],
        [
          /(^\s*branch)(.*?)(\s+order)(:\s*)(\d+\s*$)/,
          ['keyword', 'variable', 'keyword', 'delimiter.bracket', 'number']
        ],
        quotedString,
        [
          /(^\s*)(branch|reset|merge|checkout)(\s*\S+)/m,
          ['delimiter.bracket', 'keyword', 'variable']
        ],
        identifier({
          'commit|branch|merge|reset|checkout': 'keyword',
          'cherry-pick': 'keyword',
          'accTitle|accDescr|LR|BT|id|msg|type|tag': 'keyword',
          'NORMAL|REVERSE|HIGHLIGHT': 'keyword'
        }),
        comment,
        [/\^/, 'delimiter.bracket']
      ],
      info: [identifier({ showInfo: 'keyword' })],
      journey: [
        configDirectiveHandler,
        title,
        [/(section)(.*)/, ['typeKeyword', 'string']],
        variable,
        [
          /(^\s*.+?)(:)(.*?)(:)(.*?)([$,])/,
          [
            'string',
            'delimiter.bracket',
            'number',
            'delimiter.bracket',
            'variable',
            'delimiter.bracket'
          ]
        ],
        [/,/, 'delimiter.bracket'],
        [/(^\s*.+?)(:)([^:]*?)$/, ['string', 'delimiter.bracket', 'variable']],
        comment
      ],
      optionsGitGraph: [
        [
          /s$/,
          {
            nextEmbedded: 'json',
            token: 'typeKeyword'
          }
        ],
        ['end', { next: '@pop', nextEmbedded: '@pop', token: 'typeKeyword' }]
      ],
      pie: [
        configDirectiveHandler,
        diagramTitle,
        identifier({ 'showData|title|accDescr|accTitle': 'keyword' }),
        quotedString,
        [/\s*\d+/, 'number'],
        [/:/, 'delimiter.bracket'],
        comment
      ],
      requirementDiagram: [
        configDirectiveHandler,
        [/->|<-|-/, 'transition'],
        [/(\d+\.)*\d+/, 'number'],
        [looseIdentifierRegex, 'variable'],
        [/[/:{}]/, 'delimiter.bracket'],
        comment,
        quotedString
      ],
      root: [
        [/^\s*gitGraph/m, 'typeKeyword', 'gitGraph'],
        [/^\s*info/m, 'typeKeyword', 'info'],
        [/^\s*pie/m, 'typeKeyword', 'pie'],
        [/^\s*(flowchart|flowchart-v2|graph)/m, 'typeKeyword', 'flowchart'],
        [/^\s*sequenceDiagram/, 'typeKeyword', 'sequenceDiagram'],
        [/^\s*classDiagram(-v2)?/, 'typeKeyword', 'classDiagram'],
        [/^\s*journey/, 'typeKeyword', 'journey'],
        [/^\s*gantt/, 'typeKeyword', 'gantt'],
        [/^\s*stateDiagram(-v2)?/, 'typeKeyword', 'stateDiagram'],
        [/^\s*er(Diagram)?/, 'typeKeyword', 'erDiagram'],
        [/^\s*requirement(Diagram)?/, 'typeKeyword', 'requirementDiagram'],
        [/^\s*sankey-beta/m, 'typeKeyword', 'sankey'],
        [
          /^\s*(C4Context|C4Container|C4Component|C4Dynamic|C4Deployment)/m,
          'typeKeyword',
          'c4Diagram'
        ],
        configDirectiveHandler,
        [/%%[^${].*$/, 'comment']
      ],
      sankey: [
        configDirectiveHandler,
        title,
        [/(accTitle|accDescr)(\s*:)(\s*[^\n\r]+$)/, ['keyword', 'delimiter.bracket', 'string']],
        quotedString,
        [lettersRegex, 'string'],
        [/\s*\d+/, 'number'],
        [/,/, 'delimiter.bracket'],
        comment
      ],
      sequenceDiagram: [
        configDirectiveHandler,
        [/(title:?|accDescription)([^\n\r;]*$)/, ['keyword', 'string']],
        [/(autonumber)([^\S\n\r]+off[^\S\n\r]*$)/, ['keyword', 'keyword']],
        [/(autonumber)((?:[^\S\n\r]+\d+){2}[^\S\n\r]*$)/, ['keyword', 'number']],
        [/(autonumber)([^\S\n\r]+\d+[^\S\n\r]*$)/, ['keyword', 'number']],
        [
          /(link\s+)(.*?)(:)(\s*.*?)(\s*@)(\s*[^\n\r;]+)/,
          ['keyword', 'variable', 'delimiter.bracket', 'string', 'delimiter.bracket', 'string']
        ],
        [
          /((?:links|properties)\s+)([^\n\r:]*?)(:\s+)/,
          [
            { token: 'keyword' },
            { token: 'variable' },
            {
              next: '@sequenceDiagramLinksProps',
              nextEmbedded: 'javascript',
              token: 'delimiter.bracket'
            }
          ]
        ],
        variable,
        [/(--?>?>|--?[)x])[+-]?/, 'transition'],
        [/(:)([^\n:]*?$)/, ['delimiter.bracket', 'string']],
        comment
      ],
      sequenceDiagramLinksProps: [
        [/$|;/, { next: '@pop', nextEmbedded: '@pop', token: 'delimiter.bracket' }]
      ],
      stateDiagram: [
        configDirectiveHandler,
        [/note[^:]*$/, { next: 'stateDiagramNote', token: 'typeKeyword' }],
        ['hide empty description', 'keyword'],
        [/^\s*state\s(?!.*{)/, 'keyword'],
        [/(<<)(fork|join|choice)(>>)/, 'annotation'],
        [/(\[\[)(fork|join|choice)(]])/, ['delimiter.bracket', 'annotation', 'delimiter.bracket']],
        variable,
        quotedString,
        [/(:)([^\n:]*?$)/, ['delimiter.bracket', 'string']],
        [/{|}/, 'delimiter.bracket'],
        comment,
        [/-->/, 'transition'],
        [/\[.*?]/, 'string']
      ],
      stateDiagramNote: [
        [/^\s*end note$/, { next: '@pop', token: 'typeKeyword' }],
        [/.*/, 'string']
      ]
    }
  });

  const commonRules = [
    { fontStyle: 'bold', foreground: '9650c8', token: 'typeKeyword' },
    { fontStyle: 'bold', foreground: '008800', token: 'transition' },
    { foreground: '9cdcfe', token: 'identifier' }
  ];

  monacoEditor.editor.defineTheme('mermaid-dark', {
    base: 'vs-dark',
    colors: {},
    inherit: true,
    rules: commonRules
  });

  monacoEditor.editor.defineTheme('mermaid', {
    base: 'vs',
    colors: {},
    inherit: true,
    rules: [
      ...commonRules,
      { foreground: '649696', token: 'keyword' },
      { fontStyle: 'bold', foreground: 'ff0000', token: 'custom-error' },
      { foreground: 'AA8500', token: 'string' },
      { fontStyle: 'bold', foreground: '000000', token: 'delimiter.bracket' },
      { foreground: '4b4b96', token: 'annotation' },
      { foreground: '4b4b96', token: 'number' },
      { foreground: '888c89', token: 'comment' },
      { foreground: 'A22889', token: 'variable' },
      { foreground: '2BDEA8', token: 'type' }
    ]
  });

  monacoEditor.languages.registerCompletionItemProvider('mermaid', {
    provideCompletionItems: () => ({ suggestions: [] })
  });

  monacoEditor.languages.setLanguageConfiguration('mermaid', {
    // Monaco 从 brackets 推导对应的自动闭合字符。
    brackets: [
      ['(', ')'],
      ['{', '}'],
      ['[', ']']
    ],
    comments: {
      lineComment: '%%'
    }
  });
};
