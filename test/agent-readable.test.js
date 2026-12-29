import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../src/index.js';

const site = 'https://buddy.yetimates.com';

for (const path of ['/', '/index.html']) {
  test(`${path} includes valid JSON-LD in its raw HTML head`, async () => {
    const response = await worker.fetch(new Request(new URL(path, site)));
    assert.equal(response.status, 200);
    const html = await response.text();
    const head = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1];
    assert.ok(head, 'HTML head is missing');

    const scripts = /<script\b[^>]*\btype=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
    const blocks = [...html.matchAll(scripts)];
    assert.ok([...head.matchAll(scripts)].length > 0, 'JSON-LD is missing from the head');

    for (const [, source] of blocks) {
      const data = JSON.parse(source);
      assert.equal(data['@context'], 'https://schema.org');
      const nodes = data['@graph'] ?? [data];
      assert.ok(Array.isArray(nodes) && nodes.length > 0);
      for (const node of nodes) {
        assert.ok(node['@type'], 'JSON-LD node is missing @type');
      }
    }
  });
}

test('/llms.txt is plain text with a title, summary, and working same-site links', async () => {
  const served = await worker.fetch(new Request(new URL('/llms.txt', site)));
  assert.equal(served.status, 200);
  assert.match(served.headers.get('content-type'), /^text\/plain; charset=utf-8/);
  const guide = await served.text();
  assert.match(guide, /^# \S/);
  assert.match(guide, /^> \S/m);

  const links = [...guide.matchAll(/\[[^\]\n]+\]\(([^)\s]+)\)/g)];
  assert.ok(links.length > 0, 'The guide has no links');
  for (const [, href] of links) {
    const url = new URL(href);
    assert.equal(url.protocol, 'https:');
    if (url.origin === site) {
      const response = await worker.fetch(new Request(url));
      assert.equal(response.status, 200, href);
    }
  }
});
