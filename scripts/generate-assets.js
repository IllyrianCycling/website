/*
 * Illyrian Cycling - Search Asset Generator
 *
 * Reads data/itineraries.js and regenerates:
 *   frontend/sitemap.xml
 *   frontend/robots.txt
 *   frontend/schema.json            (Schema.org JSON-LD)
 *   inline JSON-LD in index.html    (optional, --inline)
 *
 * Usage:
 *   node generate-assets.js
 *   node generate-assets.js --inline --index ../frontend/index.html
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const FRONTEND = path.join(ROOT, 'frontend');
const HOME = 'https://illyriancycling.cc/';
const today = new Date().toISOString().slice(0, 10);

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > -1 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback;
};

function loadItineraries() {
  const file = path.join(FRONTEND, 'data', 'itineraries.js');
  const code = fs.readFileSync(file, 'utf8');
  const context = { window: { ILLYRIAN: {} } };
  vm.createContext(context);
  vm.runInContext(code, context);
  return (context.window.ILLYRIAN && context.window.ILLYRIAN.itineraries) || [];
}

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildSitemap() {
  const head = '<?xml version="1.0" encoding="UTF-8"?>\n';
  const root = '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
  const tail = '</urlset>\n';
  const home = `  <url>\n    <loc>${HOME}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>1.0</priority>\n  </url>\n`;
  const privacy = `  <url>\n    <loc>${HOME}privacy/</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>yearly</changefreq>\n    <priority>0.3</priority>\n  </url>\n`;
  const terms = `  <url>\n    <loc>${HOME}terms/</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>yearly</changefreq>\n    <priority>0.3</priority>\n  </url>\n`;
  return head + root + home + privacy + terms + tail;
}

function buildRobots() {
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    '',
    'Sitemap: ' + HOME + 'sitemap.xml',
    '',
  ].join('\n');
}

function readSchemaEvents(file) {
  try {
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    return (doc['@graph'] || []).filter((node) => node['@type'] === 'Event');
  } catch (err) {
    return [];
  }
}

function extractInlineEvents(html) {
  const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  if (!match) return [];
  try {
    const doc = JSON.parse(match[1]);
    return (doc['@graph'] || []).filter((node) => node['@type'] === 'Event');
  } catch (err) {
    return [];
  }
}

function buildSchema(itineraries) {
  const graph = [
    {
      '@type': 'SportsActivityLocation',
      '@id': HOME + '#organization',
      name: 'Illyrian Cycling',
      description:
        'Performance cycling camps in Montenegro, based in Lovćen. Fixed-date guided camps plus bespoke guided performance blocks.',
      url: HOME,
      image: HOME + 'images/logo.png',
      logo: HOME + 'images/logo.png',
      hasMap: 'https://www.google.com/maps/place/Lov%C4%87en/@42.3994444,18.8188889',
      telephone: '+38268101978',
      address: {
        '@type': 'PostalAddress',
        addressLocality: 'Lovćen',
        addressCountry: 'ME',
      },
      geo: {
        '@type': 'GeoCoordinates',
        latitude: 42.3994444,
        longitude: 18.8188889,
      },
      areaServed: [
        { '@type': 'Country', name: 'Montenegro' },
        { '@type': 'Place', name: 'Balkans' },
      ],
    },
    {
      '@type': 'WebSite',
      '@id': HOME + '#website',
      url: HOME,
      name: 'Illyrian Cycling',
      inLanguage: 'en',
      publisher: { '@id': HOME + '#organization' },
    },
  ];

  const events = readSchemaEvents(path.join(FRONTEND, 'schema.json'));
  const schema = { '@context': 'https://schema.org', '@graph': graph.concat(events) };
  fs.writeFileSync(path.join(FRONTEND, 'schema.json'), JSON.stringify(schema, null, 2) + '\n', 'utf8');
  return schema;
}

function injectInline(schema, indexPath) {
  const file = indexPath || path.join(FRONTEND, 'index.html');
  if (!fs.existsSync(file)) {
    console.warn('--inline: index.html not found, skipping injection');
    return;
  }
  let html = fs.readFileSync(file, 'utf8');
  const baseGraph = schema['@graph'].filter((node) => node['@type'] !== 'Event');
  const inlineSchema = {
    '@context': schema['@context'],
    '@graph': baseGraph.concat(extractInlineEvents(html)),
  };
  const script = `<script type="application/ld+json">\n${JSON.stringify(inlineSchema, null, 2)}\n</script>`;
  const start = '<!-- SEO JSON-LD START -->';
  const end = '<!-- SEO JSON-LD END -->';
  if (html.includes(start) && html.includes(end)) {
    html = html.replace(
      new RegExp(start + '[\\s\\S]*?' + end),
      start + '\n' + script + '\n' + end
    );
  } else {
    html = html.replace('</head>', '  ' + start + '\n  ' + script + '\n  ' + end + '\n</head>');
  }
  fs.writeFileSync(file, html, 'utf8');
}

function main() {
  const itineraries = loadItineraries();

  fs.writeFileSync(path.join(FRONTEND, 'sitemap.xml'), buildSitemap(), 'utf8');
  fs.writeFileSync(path.join(FRONTEND, 'robots.txt'), buildRobots(), 'utf8');
  const schema = buildSchema(itineraries);

  if (process.argv.includes('--inline')) {
    injectInline(schema, arg('--index', null));
  }

  console.log('sitemap.xml entries: 3');
  console.log('robots.txt written');
  console.log('schema.json written (' + schema['@graph'].length + ' @type nodes)');
}

main();