const { test } = require('node:test'); const assert = require('node:assert');
const { loadCore } = require('./load-core');
const C = loadCore();
const q = (title, text, url) => C.shareQuery(title, text, url);

test('shareQuery: an Amazon paper-book link gives its ISBN-10', () => {
  assert.equal(q('', '', 'https://www.amazon.ca/Fourth-Wing-Empyrean-Rebecca-Yarros/dp/1649374046/ref=sr_1_1'), '1649374046');
  assert.equal(q('', 'Look https://www.amazon.com/gp/product/080442957X?psc=1', ''), '080442957X');
});
test('shareQuery: an ISBN-13 in the shared title wins', () => {
  assert.equal(q('Amazon.com: Piranesi: 9781635577808: Clarke, Susanna: Books', '', ''), '9781635577808');
});
test('shareQuery: a Kindle page title becomes "title author"', () => {
  assert.equal(q('Fourth Wing (The Empyrean Book 1) eBook : Yarros, Rebecca: Amazon.ca: Kindle Store', 'Check out this deal on Amazon https://www.amazon.ca/dp/B0BCWQ5FXJ', ''), 'Fourth Wing Rebecca Yarros');
});
test('shareQuery: "X by Y" text from the Kindle app', () => {
  assert.equal(q('', "I'm reading Piranesi by Susanna Clarke on Kindle. https://a.co/d/1AbC", ''), 'Piranesi Susanna Clarke');
  assert.equal(q('', 'Babel by R. F. Kuang https://a.co/d/3xYz', ''), 'Babel R. F. Kuang');
});
test('shareQuery: a Kindle link with no words falls back to the link\'s name', () => {
  assert.equal(q('Amazon.ca', '', 'https://www.amazon.ca/Legends-Lattes-Novel-High-Fantasy-ebook/dp/B09GKHQXPV'), 'Legends Lattes Novel High Fantasy');
});
test('shareQuery: a bare short link or generic text gives nothing', () => {
  assert.equal(q('', 'https://a.co/d/abc123', ''), '');
  assert.equal(q('Amazon', 'Check out this deal on Amazon https://a.co/d/abc123', ''), '');
  assert.equal(q(undefined, null, undefined), '');
});
test('shareQuery: words mode skips the ISBN for a fallback search', () => {
  assert.equal(q('', 'Check out this deal on Amazon https://www.amazon.ca/Piranesi-Susanna-Clarke/dp/1635575761/ref=x', ''), '1635575761');
  assert.equal(C.shareQuery('', 'Check out this deal on Amazon https://www.amazon.ca/Piranesi-Susanna-Clarke/dp/1635575761/ref=x', '', true), 'Piranesi Susanna Clarke');
});
