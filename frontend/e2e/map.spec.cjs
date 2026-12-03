const { test, expect } = require('@playwright/test');

test.use({
  browserName: 'chromium',
  viewport: { width: 1440, height: 900 },
  launchOptions: {
    args: ['--enable-webgl', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  }
});

const point = (id, lng, lat, label, value, estimate = false) => ({
  type:'Feature',geometry:{type:'Point',coordinates:[lng,lat]},
  properties:{id,label,value,color:'#62b3cc',time:'2026-12-03T00:00:00Z',estimate}
});
const regionPolygon = {
  type:'Polygon',coordinates:[[[85,27.6],[85.5,27.6],[85.5,28.1],[85,28.1],[85,27.6]]]
};
const forecastTimes = Array.from({length:48}, (_,i) =>
  new Date(Date.UTC(2026,11,3,i)).toISOString().replace('.000Z','Z'));

const weatherNational = {
  provider:'Open-Meteo',data_type:'model-derived national sample points',timezone:'UTC',
  timestamps:forecastTimes,
  samples:[{
    id:'sample-1',longitude:85.25,latitude:27.9,
    current:{time:forecastTimes[0],temperature_c:18,precipitation_mm:0},
    hourly:{temperature_c:Array.from({length:48},(_,i)=>18+i/3),
      precipitation_mm:Array.from({length:48},(_,i)=>i*.1)}
  }],
  display_grid:{type:'FeatureCollection',features:[{
    type:'Feature',properties:{longitude:85.25,latitude:27.85},geometry:regionPolygon
  }]}
};
const polyCollection = {type:'FeatureCollection',features:[
  {type:'Feature',properties:{},geometry:regionPolygon}
]};

async function mockServices(page) {
  await page.route('**/styles/fiord*', route => route.fulfill({
    status:200,contentType:'application/json',
    body:JSON.stringify({
      version:8,
      glyphs:'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
      sources:{},
      layers:[{id:'fixture-background',type:'background',
        paint:{'background-color':'#2d3f55'}}]
    })
  }));
  const whitePixel = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Yjt0a8AAAAASUVORK5CYII=', 'base64');
  await page.route(/tile\.openstreetmap\.org|tile\.openmaps\.fr|server\.arcgisonline\.com/, route =>
    route.fulfill({status:200,contentType:'image/png',body:whitePixel}));
  await page.route('**/api/admin/province-boundaries', route => route.fulfill({
    status:200,contentType:'application/json',
    body:JSON.stringify({provinces:polyCollection,national:polyCollection})
  }));
  await page.route('**/api/admin/hierarchy', route => route.fulfill({
    status:200,contentType:'application/json',
    body:JSON.stringify({
      provinces:[{id:3,label:'Bagmati'}],
      districts:[{id:1,label:'Rasuwa',province_id:3}],
      municipalities:[{id:1,label:'Gosaikunda',province_id:3,district_id:1}],
      wards:[{id:6,label:'Ward 1',number:1,province_id:3,district_id:1,municipality_id:1}]
    })
  }));
  await page.route('**/api/admin/region?*', route => {
    const u=new URL(route.request().url());
    route.fulfill({status:200,contentType:'application/json',
      body:JSON.stringify({
        level:u.searchParams.get('level'),id:Number(u.searchParams.get('id')),
        bbox:[85,27.6,85.5,28.1],
        boundary:polyCollection,grid:polyCollection,point_ids:[],
      })});
  });
  await page.route('**/api/weather/nepal?*', route => route.fulfill({
    status:200,contentType:'application/json',body:JSON.stringify(weatherNational)
  }));
  await page.route('**/api/weather/frame?*', route => {
    const q=new URL(route.request().url()).searchParams;
    const hour=Number(q.get('hour')||'0');
    const filtered=q.has('level');
    const fvalue=65+hour;
    const features={
      type:'FeatureCollection',
      features:[point(filtered?'estimated-ward':'sample-1',85.25,27.9,`${fvalue}°F`,fvalue,filtered)]
    };
    route.fulfill({status:200,contentType:'application/json',
      body:JSON.stringify({
        provider:'Open-Meteo',time:forecastTimes[hour],
        mode:q.get('mode')||'monitor',variable:q.get('variable')||'temperature',
        points:features,grid:{type:'FeatureCollection',features:[{
          type:'Feature',geometry:regionPolygon,
          properties:{value:fvalue,color:hour%2?'#52799c':'#79aab0'}
        }]},
        point_range:{minimum:fvalue,maximum:fvalue},
        grid_range:{minimum:fvalue,maximum:fvalue},
        sample_count:1,cell_count:1,
        processing:'Python interpolated preview'
      })
    });
  });
}
const hasLayer = async (page,id) =>
  page.evaluate(id => Boolean(window.__floodscopeMap?.getLayer(id)),id);
const userLayerCount = page =>
  page.evaluate(() => window.__floodscopeMap?.getStyle()?.layers
    .filter(layer => layer.id.startsWith('fs-layer-') && layer.id.endsWith('-fill')).length || 0);

test('theme and satellite switching preserve live weather and uploaded geometry', async ({page}) => {
  await mockServices(page);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto('http://127.0.0.1:5173/',{waitUntil:'domcontentloaded'});
  await expect(page.locator('html')).toHaveAttribute('data-theme','light');
  await expect.poll(() => hasLayer(page,'fs-npl-point-circles'),{timeout:25000}).toBe(true);
  await expect.poll(() => hasLayer(page,'fs-province-lines'),{timeout:15000}).toBe(true);
  await expect.poll(() => page.evaluate(() =>
    window.__floodscopeMap?.getLayoutProperty('fs-base-layer-osm','visibility')))
    .toBe('visible');

  await page.getByRole('link',{name:'Data library'}).click();
  await page.locator('input[type="file"]').setInputFiles({
    name:'test-boundary.geojson',mimeType:'application/geo+json',
    buffer:Buffer.from(JSON.stringify(polyCollection))
  });
  await expect(page.getByText('test-boundary.geojson')).toBeVisible();
  await page.getByRole('link',{name:'Map',exact:true}).click();
  await expect.poll(()=>userLayerCount(page),{timeout:20000}).toBeGreaterThan(0);

  await page.getByRole('button',{name:'Switch to dark mode'}).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await expect.poll(()=>userLayerCount(page)).toBeGreaterThan(0);
  expect(await hasLayer(page,'fs-npl-point-circles')).toBe(true);
  expect(await hasLayer(page,'fs-province-lines')).toBe(true);
  await page.getByRole('button',{name:'Switch to light mode'}).click();
  await expect.poll(()=>userLayerCount(page)).toBeGreaterThan(0);
  expect(await hasLayer(page,'fs-npl-point-circles')).toBe(true);
  await expect.poll(() => page.evaluate(() =>
    window.__floodscopeMap?.getLayoutProperty('fs-base-layer-osm','visibility')))
    .toBe('visible');

  await page.getByRole('button',{name:'Select basemap'}).click();
  await page.getByRole('button',{name:/Satellite Esri World Imagery/i}).click();
  await expect.poll(() => page.evaluate(() =>
    window.__floodscopeMap?.getLayoutProperty('fs-base-layer-satellite','visibility')))
    .toBe('visible');
  expect(await hasLayer(page,'fs-province-lines')).toBe(true);
  expect(await hasLayer(page,'fs-npl-point-circles')).toBe(true);
  await page.screenshot({path:'test-results/map-v8.png',fullPage:true});
  expect(errors).toEqual([]);
});

test('searchable geographic drawer and forecast time slider update point and grid', async ({page}) => {
  await mockServices(page);
  await page.goto('http://127.0.0.1:5173/',{waitUntil:'domcontentloaded'});
  await expect.poll(() => hasLayer(page,'fs-npl-point-circles'),{timeout:25000}).toBe(true);
  await page.getByRole('button',{name:'Geographic filter'}).click();
  await page.getByRole('button',{name:'Select Province'}).click();
  await page.getByRole('option',{name:'Bagmati'}).click();
  await expect.poll(() => hasLayer(page,'fs-admin-selected-outline')).toBe(true);
  await expect.poll(() => page.getByText('Selected area weather').count()).toBe(1);
  await page.getByRole('tab',{name:'FORECAST'}).click();
  await expect(page.locator('input[aria-label="Forecast hour"]')).toBeVisible();
  const range=page.locator('input[aria-label="Forecast hour"]');
  await range.focus(); await range.press('ArrowRight');
  await expect(page.getByText('2 / 48')).toBeVisible();
  await page.getByRole('button',{name:'GRID',exact:true}).click();
  await expect.poll(() => page.evaluate(() =>
    window.__floodscopeMap?.getLayoutProperty('fs-npl-grid-fill','visibility')))
    .toBe('visible');
  await page.getByRole('button',{name:'POINT',exact:true}).click();
  await expect.poll(() => page.evaluate(() =>
    window.__floodscopeMap?.getLayoutProperty('fs-npl-point-circles','visibility')))
    .toBe('visible');
});
