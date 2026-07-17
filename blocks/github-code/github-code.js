const LANGUAGES = {
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  json: 'json',
  css: 'css',
  html: 'xml',
  htm: 'xml',
  md: 'markdown',
  yaml: 'yaml',
  yml: 'yaml',
  sh: 'bash',
  bash: 'bash',
  java: 'java',
  py: 'python',
  xml: 'xml',
  svg: 'xml',
};

function parseGithubUrl(href) {
  let url;
  try {
    url = new URL(href);
  } catch (e) {
    return null;
  }
  if (url.hostname !== 'github.com') return null;
  const match = url.pathname.match(/^\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/);
  if (!match) return null;
  const [, owner, repo, ref, path] = match;
  let startLine;
  let endLine;
  const lines = url.hash.match(/^#L(\d+)(?:C\d+)?(?:-L(\d+)(?:C\d+)?)?$/);
  if (lines) {
    startLine = parseInt(lines[1], 10);
    endLine = lines[2] ? parseInt(lines[2], 10) : startLine;
  }
  return {
    owner, repo, ref, path, startLine, endLine,
  };
}

function showError(pre, href) {
  const error = document.createElement('div');
  error.className = 'github-code-error';
  const message = document.createElement('p');
  message.textContent = "Couldn't load code from GitHub.";
  const link = document.createElement('a');
  link.href = href;
  link.textContent = href;
  link.target = '_blank';
  link.rel = 'noopener';
  error.append(message, link);
  pre.replaceWith(error);
}

function addToggle(block, lineCount) {
  block.classList.add('is-collapsible');
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'github-code-toggle';
  toggle.textContent = `Show all ${lineCount} lines`;
  toggle.setAttribute('aria-expanded', 'false');
  toggle.addEventListener('click', () => {
    const expanded = block.classList.toggle('is-expanded');
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.textContent = expanded ? 'Show fewer lines' : `Show all ${lineCount} lines`;
    // collapsing from the bottom of a long file strands the viewport far below
    // the block; bring it back so the toggle stays visible
    if (!expanded && block.getBoundingClientRect().top < 0) block.scrollIntoView();
  });
  block.append(toggle);
}

function applyHighlight(code) {
  const languageClass = [...code.classList].find((c) => c.startsWith('language-'));
  const language = languageClass ? languageClass.slice('language-'.length) : '';
  delete code.dataset.highlighted;
  if (window.hljs.getLanguage(language)) {
    window.hljs.highlightElement(code);
  } else {
    // the vendored /libs/highlight build registers only a few grammars; for the
    // rest hljs falls back to no-highlight and drops the themed panel, so apply
    // the theme class directly and mark the element as done for highlightAll
    code.classList.add('hljs');
    code.dataset.highlighted = 'yes';
  }
}

function highlightWhenReady(code) {
  if (window.hljs) {
    applyHighlight(code);
    return;
  }
  // the page loads highlight.js lazily; wait for it in case the fetch resolved
  // first, and give up quietly on pages that never load it
  let waited = 0;
  const timer = setInterval(() => {
    waited += 200;
    if (window.hljs) {
      clearInterval(timer);
      applyHighlight(code);
    } else if (waited >= 10000 || !code.isConnected) {
      clearInterval(timer);
    }
  }, 200);
}

async function loadCode(block, pre, code, info, href) {
  const rawUrl = `https://raw.githubusercontent.com/${info.owner}/${info.repo}/${info.ref}/${info.path}`;
  try {
    const resp = await fetch(rawUrl);
    if (!resp.ok) {
      showError(pre, href);
      return;
    }
    const text = await resp.text();
    let lines = text.split('\n');
    if (lines.length && lines[lines.length - 1] === '') lines = lines.slice(0, -1);
    if (info.startLine) {
      if (info.startLine > info.endLine || info.startLine > lines.length) {
        showError(pre, href);
        return;
      }
      lines = lines.slice(info.startLine - 1, Math.min(info.endLine, lines.length));
    }
    code.textContent = lines.join('\n');
    block.classList.add('is-loaded');
    highlightWhenReady(code);
    if (lines.length > 40) addToggle(block, lines.length);
  } catch (e) {
    showError(pre, href);
  }
}

export default function decorate(block) {
  const anchor = block.querySelector('a');
  const href = anchor ? anchor.href : block.textContent.trim();
  const info = parseGithubUrl(href);
  if (!info) {
    block.classList.add('github-code-error');
    return;
  }

  block.textContent = '';

  const header = document.createElement('div');
  header.className = 'github-code-header';

  const path = document.createElement('span');
  path.className = 'github-code-path';
  // info.path is percent-encoded (used as-is for the raw URL); decode for display
  try {
    path.textContent = decodeURIComponent(info.path);
  } catch (e) {
    path.textContent = info.path;
  }
  header.append(path);

  const ref = document.createElement('span');
  ref.className = 'github-code-ref';
  ref.textContent = /^[0-9a-f]{40}$/.test(info.ref) ? info.ref.slice(0, 7) : info.ref;
  header.append(ref);

  if (info.startLine) {
    const caption = document.createElement('span');
    caption.className = 'github-code-lines';
    caption.textContent = info.startLine === info.endLine
      ? `Line ${info.startLine}`
      : `Lines ${info.startLine}–${info.endLine}`;
    header.append(caption);
  }

  const view = document.createElement('a');
  view.className = 'github-code-view';
  view.href = href;
  view.textContent = 'View on GitHub';
  view.target = '_blank';
  view.rel = 'noopener';
  header.append(view);

  const pre = document.createElement('pre');
  const code = document.createElement('code');
  const extension = info.path.split('.').pop().toLowerCase();
  const language = Object.hasOwn(LANGUAGES, extension) ? LANGUAGES[extension] : 'plaintext';
  code.className = `language-${language}`;
  code.textContent = 'Loading code…';
  pre.append(code);

  block.append(header, pre);

  const observer = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) {
      observer.disconnect();
      loadCode(block, pre, code, info, href);
    }
  }, { root: null, rootMargin: '200px', threshold: 0 });
  observer.observe(block);
}
