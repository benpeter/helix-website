/* eslint-disable no-unused-expressions */
/* global describe before after it */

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
    fetchStub.callsFake(async (url) => {
      const href = String(url);
      if (href.includes('missing.js')) {
        return { ok: false, status: 404, text: async () => 'Not Found' };
      }
      if (href.includes('big.js')) {
        return { ok: true, status: 200, text: async () => BIG_FIXTURE };
      }
      return { ok: true, status: 200, text: async () => JS_FIXTURE };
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

    // wait for the deferred fetch so it stays within this test's stub lifetime
    await poll(() => block.querySelector('pre code').textContent !== 'Loading code…');
  });

  it('renders fetched code with the mapped language class', async () => {
    const block = getBlock('success');
    decorate(block);

    const code = block.querySelector('pre code');
    expect(code).to.exist;
    expect(code.className).to.include('language-javascript');

    await poll(() => code.textContent === JS_FIXTURE);
    expect(code.textContent).to.equal(JS_FIXTURE);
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
    expect(block.querySelector('pre')).to.not.exist;
  });

  it('collapses long files and toggles expansion', async () => {
    const block = getBlock('collapse');
    decorate(block);

    await poll(() => block.classList.contains('is-collapsible'));
    expect(block.classList.contains('is-collapsible')).to.be.true;

    const toggle = block.querySelector('button.github-code-toggle');
    expect(toggle).to.exist;
    expect(toggle.textContent).to.include('Show all 50 lines');

    toggle.click();
    expect(block.classList.contains('is-expanded')).to.be.true;
    expect(toggle.textContent).to.include('Show fewer lines');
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
