/* eslint-disable no-unused-expressions */
/* global describe before after afterEach it */

import { readFile } from '@web/test-runner-commands';
import { expect } from '@esm-bundle/chai';
import sinon from 'sinon';
import decorate from '../../../blocks/github-code/github-code.js';

const mock = await readFile({ path: './github-code.mock.html' });
document.body.innerHTML = mock;

const JS_FIXTURE = [
  'const one = 1;',
  'const two = 2;',
  'const three = 3;',
  'const four = 4;',
  'const five = 5;',
].join('\n');

const BIG_FIXTURE = Array.from({ length: 50 }, (_, i) => `line ${i + 1}`).join('\n');

// exactly 40 lines; served with a trailing newline like the other fixtures
const EDGE_FIXTURE = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`).join('\n');

// stay under mocha's 2s test timeout so failures surface as assertions
const poll = async (check, timeout = 1500, interval = 50) => {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (check()) return true;
    // eslint-disable-next-line no-await-in-loop
    await new Promise((resolve) => {
      setTimeout(resolve, interval);
    });
  }
  return check();
};

const getBlock = (fixture) => document.querySelector(`.github-code[data-fixture="${fixture}"]`);

describe('github-code block', () => {
  let fetchStub;
  let ioStub;

  before(() => {
    // real IntersectionObserver does not fire in wtr's hidden iframes when the
    // full suite runs several test files at once — stub it so the deferred
    // fetch path runs deterministically (observe() intersects immediately)
    ioStub = sinon.stub(window, 'IntersectionObserver').callsFake((callback) => {
      const observer = {
        observe: (target) => callback([{ isIntersecting: true, target }], observer),
        disconnect: () => {},
        unobserve: () => {},
      };
      return observer;
    });
    fetchStub = sinon.stub(window, 'fetch');
    // real raw.githubusercontent.com responses end with a newline — serve the
    // fixtures the same way so the trailing-empty-line strip is exercised
    fetchStub.callsFake(async (url) => {
      const href = String(url);
      if (href.includes('missing.js')) {
        return { ok: false, status: 404, text: async () => 'Not Found' };
      }
      if (href.includes('big.js')) {
        return { ok: true, status: 200, text: async () => `${BIG_FIXTURE}\n` };
      }
      if (href.includes('edge.js')) {
        return { ok: true, status: 200, text: async () => `${EDGE_FIXTURE}\n` };
      }
      return { ok: true, status: 200, text: async () => `${JS_FIXTURE}\n` };
    });
  });

  after(() => {
    fetchStub.restore();
    ioStub.restore();
  });

  it('renders header with file path, short SHA chip, and GitHub link', async () => {
    const block = getBlock('header');
    const originalUrl = block.querySelector('a').href;
    decorate(block);

    const header = block.querySelector('.github-code-header');
    expect(header).to.exist;
    expect(header.textContent).to.include('scripts/scripts.js');
    expect(header.textContent).to.include('0123456');
    expect(header.textContent).to.not.include('0123456789abcdef');

    const viewLink = [...header.querySelectorAll('a')]
      .find((a) => a.textContent.trim() === 'View on GitHub');
    expect(viewLink).to.exist;
    expect(viewLink.href).to.equal(originalUrl);
    expect(viewLink.target).to.equal('_blank');
    expect(viewLink.rel).to.equal('noopener');

    // wait for the deferred fetch so it stays within this test's stub lifetime
    await poll(() => block.querySelector('pre code').textContent !== 'Loading code…');
  });

  it('renders fetched code with the mapped language class', async () => {
    const block = getBlock('success');
    decorate(block);

    const code = block.querySelector('pre code');
    expect(code).to.exist;
    expect(code.className).to.include('language-javascript');

    // the fetched text ends with a newline; the rendered code must not
    await poll(() => code.textContent === JS_FIXTURE);
    expect(code.textContent).to.equal(JS_FIXTURE);
    expect(block.classList.contains('is-loaded')).to.be.true;
  });

  it('renders only the requested line range with a caption', async () => {
    const block = getBlock('range');
    decorate(block);

    const header = block.querySelector('.github-code-header');
    expect(header.textContent).to.include('Lines 2–4');

    const code = block.querySelector('pre code');
    const expected = ['const two = 2;', 'const three = 3;', 'const four = 4;'].join('\n');
    await poll(() => code.textContent === expected);
    expect(code.textContent).to.equal(expected);
  });

  it('renders an error state with a link on 404', async () => {
    const block = getBlock('error');
    const originalUrl = block.querySelector('a').href;
    decorate(block);

    await poll(() => block.querySelector('.github-code-error'));
    const error = block.querySelector('.github-code-error');
    expect(error).to.exist;
    expect(error.textContent).to.include("Couldn't load code from GitHub.");
    const link = error.querySelector('a');
    expect(link).to.exist;
    expect(link.href).to.equal(originalUrl);
    expect(link.target).to.equal('_blank');
    expect(link.rel).to.equal('noopener');
    expect(block.querySelector('pre')).to.not.exist;
  });

  it('renders an error state for an invalid line range', async () => {
    const block = getBlock('badrange');
    const originalUrl = block.querySelector('a').href;
    decorate(block);

    await poll(() => block.querySelector('.github-code-error'));
    const error = block.querySelector('.github-code-error');
    expect(error).to.exist;
    expect(error.querySelector('a').href).to.equal(originalUrl);
  });

  it('flags an unparseable URL and leaves the link in place', () => {
    const block = getBlock('unparseable');
    const originalUrl = block.querySelector('a').href;
    decorate(block);

    expect(block.classList.contains('github-code-error')).to.be.true;
    const link = block.querySelector('a');
    expect(link).to.exist;
    expect(link.href).to.equal(originalUrl);
    expect(block.querySelector('pre')).to.not.exist;
  });

  it('falls back to plaintext for extensions shadowing Object.prototype', async () => {
    // 'constructor' survives toLowerCase() and hits Object.prototype.constructor
    const block = getBlock('proto-ext');
    decorate(block);

    const code = block.querySelector('pre code');
    expect(code.className).to.equal('language-plaintext');
    await poll(() => code.textContent !== 'Loading code…');
  });

  it('decodes the file path for display but fetches the encoded path', async () => {
    const block = getBlock('unicode-path');
    decorate(block);

    const path = block.querySelector('.github-code-path');
    expect(path.textContent).to.equal('docs/über guide.md');

    await poll(() => fetchStub.getCalls()
      .some((call) => String(call.args[0]).endsWith('/docs/%C3%BCber%20guide.md')));
    expect(fetchStub.getCalls()
      .some((call) => String(call.args[0]).endsWith('/docs/%C3%BCber%20guide.md'))).to.be.true;
  });

  it('collapses long files and toggles expansion', async () => {
    const block = getBlock('collapse');
    decorate(block);

    await poll(() => block.classList.contains('is-collapsible'));
    expect(block.classList.contains('is-collapsible')).to.be.true;

    const toggle = block.querySelector('button.github-code-toggle');
    expect(toggle).to.exist;
    expect(toggle.textContent).to.include('Show all 50 lines');
    expect(toggle.getAttribute('aria-expanded')).to.equal('false');

    toggle.click();
    expect(block.classList.contains('is-expanded')).to.be.true;
    expect(toggle.textContent).to.include('Show fewer lines');
    expect(toggle.getAttribute('aria-expanded')).to.equal('true');

    toggle.click();
    expect(block.classList.contains('is-expanded')).to.be.false;
    expect(toggle.getAttribute('aria-expanded')).to.equal('false');
  });

  it('does not collapse a 40-line file served with a trailing newline', async () => {
    const block = getBlock('edge');
    decorate(block);

    const code = block.querySelector('pre code');
    await poll(() => code.textContent === EDGE_FIXTURE);
    expect(code.textContent).to.equal(EDGE_FIXTURE);
    expect(block.classList.contains('is-collapsible')).to.be.false;
    expect(block.querySelector('button.github-code-toggle')).to.not.exist;
  });

  describe('highlighting', () => {
    // mimics the real hljs contract: highlightElement marks the element only
    // when the grammar is registered (the site's vendored build lacks many)
    const makeHljs = (registered) => ({
      getLanguage: (lang) => (registered.includes(lang) ? {} : undefined),
      highlightElement: sinon.spy((el) => {
        el.classList.add('hljs');
        el.dataset.highlighted = 'yes';
      }),
    });

    const makeBlock = (url) => {
      const block = document.createElement('div');
      block.className = 'github-code block';
      const a = document.createElement('a');
      a.href = url;
      a.textContent = url;
      const cell = document.createElement('div');
      cell.append(a);
      const row = document.createElement('div');
      row.append(cell);
      block.append(row);
      document.body.append(block);
      return block;
    };

    afterEach(() => {
      delete window.hljs;
      document.querySelectorAll('.github-code:not([data-fixture])').forEach((b) => b.remove());
    });

    it('highlights through hljs when the grammar is registered', async () => {
      window.hljs = makeHljs(['javascript']);
      const block = makeBlock('https://github.com/adobe/helix-website/blob/main/scripts/known.js');
      decorate(block);

      const code = block.querySelector('pre code');
      await poll(() => code.classList.contains('hljs'));
      // blocks from earlier tests may still hold waiting highlighters, so
      // assert against this element rather than global call counts
      expect(window.hljs.highlightElement.calledWith(code)).to.be.true;
      expect(code.classList.contains('hljs')).to.be.true;
    });

    it('falls back to a themed panel when the grammar is missing', async () => {
      window.hljs = makeHljs(['javascript']);
      const block = makeBlock('https://github.com/adobe/helix-website/blob/main/head.html');
      decorate(block);

      const code = block.querySelector('pre code');
      await poll(() => code.classList.contains('hljs'));
      expect(window.hljs.highlightElement.neverCalledWith(code)).to.be.true;
      expect(code.classList.contains('hljs')).to.be.true;
      expect(code.dataset.highlighted).to.equal('yes');
      expect(code.className).to.include('language-xml');
    });

    it('applies highlighting when hljs loads after the code has filled', async () => {
      const block = makeBlock('https://github.com/adobe/helix-website/blob/main/scripts/late.js');
      decorate(block);

      const code = block.querySelector('pre code');
      await poll(() => code.textContent.startsWith('const one'));
      expect(code.classList.contains('hljs')).to.be.false;

      window.hljs = makeHljs(['javascript']);
      await poll(() => code.classList.contains('hljs'), 1900, 100);
      expect(window.hljs.highlightElement.calledWith(code)).to.be.true;
      expect(code.classList.contains('hljs')).to.be.true;
    });
  });
});

describe('github-code autoblock', () => {
  let buildAutoBlocks;

  before(async () => {
    // scripts.js runs loadPage(document) on import (side effect); give it a
    // minimal frame to run against before importing (same pattern as
    // tests/scripts/lib-franklin.test.js: fixtures first, then dynamic import).
    document.head.innerHTML += '<meta name="supressframe" content="true">';
    document.body.innerHTML = '<header></header><main><div></div></main><footer></footer>';
    ({ buildAutoBlocks } = await import('../../../scripts/scripts.js'));
  });

  const runAutoBlocks = (html) => {
    const main = document.createElement('main');
    main.innerHTML = html;
    buildAutoBlocks(main);
    return main;
  };

  it('turns a bare alone-in-paragraph blob link into a github-code block', () => {
    const url = 'https://github.com/adobe/helix-website/blob/main/scripts/scripts.js';
    const main = runAutoBlocks(`<div><p><a href="${url}">${url}</a></p></div>`);
    const block = main.querySelector('div.github-code');
    expect(block).to.exist;
    expect(main.querySelector('p')).to.not.exist;
    expect(block.querySelector('a').href).to.equal(url);
  });

  it('fires inside a section div carrying section-metadata classes', () => {
    // pages with section metadata (e.g. /docs/aem-embed) serve their section
    // divs with classes already set server-side
    const url = 'https://github.com/adobe/aem-embed/blob/main/scripts/aem-embed.js';
    const main = runAutoBlocks(`<div class="content"><p><a href="${url}">${url}</a></p></div>`);
    expect(main.querySelectorAll('div.github-code').length).to.equal(1);
    expect(main.querySelectorAll('p').length).to.equal(0);
  });

  it('leaves a prose-text blob link untouched', () => {
    const url = 'https://github.com/adobe/helix-website/blob/main/scripts/scripts.js';
    const main = runAutoBlocks(`<div><p>See <a href="${url}">this file</a> for details.</p></div>`);
    expect(main.querySelector('div.github-code')).to.not.exist;
    expect(main.querySelector('p a')).to.exist;
  });

  it('leaves a bare blob link inside an authored block untouched', () => {
    const url = 'https://github.com/adobe/helix-website/blob/main/styles/styles.css';
    const main = runAutoBlocks(
      `<div><div class="whatever"><div><p><a href="${url}">${url}</a></p></div></div></div>`,
    );
    expect(main.querySelector('div.github-code')).to.not.exist;
    expect(main.querySelector('.whatever p a')).to.exist;
  });

  // count-based assertions: a failing expect(element).to.not.exist stalls the
  // test runner while it serializes the DOM node for the error message
  it('leaves a bare blob link in a list item untouched', () => {
    const url = 'https://github.com/adobe/helix-website/blob/main/scripts/scripts.js';
    const main = runAutoBlocks(`<div><ul><li><p><a href="${url}">${url}</a></p></li></ul></div>`);
    expect(main.querySelectorAll('div.github-code').length).to.equal(0);
    expect(main.querySelectorAll('li p a').length).to.equal(1);
  });

  it('leaves a bare blob link in a blockquote untouched', () => {
    const url = 'https://github.com/adobe/helix-website/blob/main/scripts/scripts.js';
    const main = runAutoBlocks(
      `<div><blockquote><p><a href="${url}">${url}</a></p></blockquote></div>`,
    );
    expect(main.querySelectorAll('div.github-code').length).to.equal(0);
    expect(main.querySelectorAll('blockquote p a').length).to.equal(1);
  });

  it('leaves non-blob GitHub URLs alone and still autoblocks gists as embed', () => {
    const treeUrl = 'https://github.com/adobe/helix-website/tree/main/scripts';
    const gistUrl = 'https://gist.github.com/someone/0123456789abcdef';
    const main = runAutoBlocks(
      `<div><p><a href="${treeUrl}">${treeUrl}</a></p><p><a href="${gistUrl}">${gistUrl}</a></p></div>`,
    );
    expect(main.querySelector('div.github-code')).to.not.exist;
    expect(main.querySelector('div.embed')).to.exist;
  });
});
