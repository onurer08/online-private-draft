const urls = [
  'https://drop-api.ea.com/rating/ea-sports-fc-27?locale=en&limit=2',
  'https://drop-api.ea.com/rating/fc-27?locale=en&limit=2',
  'https://drop-api.ea.com/rating/fc-26?locale=en&limit=2',
  'https://drop-api.ea.com/rating/ea-sports-fc?locale=en&limit=2&offset=0',
  'https://www.ea.com/games/ea-sports-fc/ratings',
];

for (const url of urls) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const ct = r.headers.get('content-type') ?? '';
    console.log(r.status, ct, url);
    if (r.ok && ct.includes('json')) {
      const j = await r.json();
      const it = j.items?.[0];
      console.log('  total:', j.totalItems, 'sample:', it ? {
        id: it.id,
        firstName: it.firstName,
        lastName: it.lastName,
        overallRating: it.overallRating,
        avatarUrl: it.avatarUrl,
        teamImg: it.team?.imageUrl,
        natImg: it.nationality?.imageUrl,
      } : null);
    } else if (r.ok && ct.includes('html')) {
      const txt = await r.text();
      const dropApi = [...new Set(txt.match(/https:\/\/drop-api\.ea\.com[^\s"'<>\\]+/g) ?? [])];
      const pulse = [...new Set(txt.match(/https:\/\/ratings-images-prod\.pulse\.ea\.com[^\s"'<>\\]+/g) ?? [])];
      const dropAssets = [...new Set(txt.match(/https:\/\/drop-assets\.ea\.com[^\s"'<>\\]+/g) ?? [])];
      console.log('  drop-api refs:', dropApi.slice(0, 8));
      console.log('  pulse refs:', pulse.slice(0, 8));
      console.log('  drop-assets refs:', dropAssets.slice(0, 8));
      // Check for FC27 ratings API slug inside __NEXT_DATA__ or JS text
      const slugMatches = [...new Set(txt.match(/rating\/[a-z0-9-]+/gi) ?? [])];
      console.log('  rating slugs:', slugMatches.slice(0, 10));
      const nextData = txt.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
      if (nextData) {
        console.log('  __NEXT_DATA__ length:', nextData[1].length);
        const fc27InNext = nextData[1].match(/FC27[^"\\]{0,80}/g) ?? [];
        console.log('  FC27 refs in NEXT_DATA:', [...new Set(fc27InNext)].slice(0, 10));
      }
    }
  } catch (e) {
    console.log('ERR', url, e.message);
  }
}

// Verify FC 27 crest/team/flag patterns using drop-assets from sample if any
const testIds = [231747, 190042, 237067, 1397];
for (const id of testIds) {
  const url = `https://ratings-images-prod.pulse.ea.com/FC27/components/players/p${id}.webp`;
  const r = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(5000) });
  console.log(`FC27 portrait p${id}: ${r.status} ${r.headers.get('content-type')}`);
}
