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
const defaultFloodEvent = {
  date:'2026-08-26',
  title:'Bhotekoshi–Trishuli 2026',
  subtitle:'Retrospective flood susceptibility and mapped impact',
  model:'XGBoost',
  resolution_m:30,
  bbox:[84.96405,27.788187,85.400146,28.291896],
  model_metrics:{spatial_cv_pr_auc:.96315},
  building_validation:{footprint_intersected_buildings:1384},
  layers:{footprint:{source:'HOT historical flood extent'}},
  classes:[
    {id:1,name:'Very low',color:'#4b94bd',range:'[0,.2)',area_km2:61.66,n_cells:68512},
    {id:2,name:'Low',color:'#5eaa99',range:'[.2,.4)',area_km2:2.04,n_cells:2264},
    {id:3,name:'Moderate',color:'#ebc35e',range:'[.4,.6)',area_km2:1.65,n_cells:1834},
    {id:4,name:'High',color:'#dd8b4f',range:'[.6,.8)',area_km2:1.88,n_cells:2091},
    {id:5,name:'Very high',color:'#b65356',range:'[.8,1]',area_km2:18.35,n_cells:20392}
  ]
};
const analyticsReport = {
  map:{type:'FeatureCollection',features:['R001','R010'].map((reach_id,index) => ({
    type:'Feature',
    geometry:regionPolygon,
    properties:{
      reach_id,area_ha:12.5,coverage_pct:90,buildings_exposed:30+index,
      roads_exposed_km:4.2,building_exposure_pct:32+index,
      road_exposure_pct:21,local_i:0.1,local_q:0.4,local_p:0.5,
      cluster:'Not significant',channel_km:5,observed_buildings:100,
      observed_road_km:20,neighbours:1,focus_lon:85.25,focus_lat:27.9
    }
  }))},
  summary:{
    coverage_pct:91.8,covered_reaches:2,observed_buildings:200,
    exposed_buildings:61,exposed_road_km:8.4,impact_ha:25,
    global:{statistic:0.02,p:0.55,n:2,expected:-0.5,permutations:9999}
  }
};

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
  await page.route('**/api/weather/historical?*', route => route.fulfill({
    status:200,contentType:'application/json',
    body:JSON.stringify({
      source:'Open-Meteo Historical Weather API',
      interpretation:'Reanalysis context only; not causal attribution.',
      data:{
        hourly:{
          time:['2026-08-20T00:00','2026-08-20T01:00','2026-08-21T00:00'],
          precipitation:[0.2,0.3,1.1]
        },
        hourly_units:{precipitation:'mm'}
      }
    })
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
async function mockDefaultFloodStudy(page) {
  await page.route('**/api/flood/event', route => route.fulfill({
    status:200,contentType:'application/json',body:JSON.stringify(defaultFloodEvent)
  }));
  await page.route('**/api/flood/footprint', route => route.fulfill({
    status:200,contentType:'application/json',body:JSON.stringify(polyCollection)
  }));
  await page.route('**/api/flood/predictors', route => route.fulfill({
    status:200,contentType:'application/json',body:JSON.stringify({predictors:[]})
  }));
  await page.route('**/api/exposure', route => route.fulfill({
    status:200,contentType:'application/json',body:JSON.stringify({map:polyCollection,summary:{}})
  }));
  await page.route('**/api/exposure/layers/**', route => route.fulfill({
    status:200,contentType:'application/geo+json',
    body:JSON.stringify({type:'FeatureCollection',features:[]})
  }));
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
  await page.goto('http://127.0.0.1:5173/?monitor=1',{waitUntil:'domcontentloaded'});
  await expect(page.locator('html')).toHaveAttribute('data-theme','light');
  await expect.poll(() => hasLayer(page,'fs-npl-point-circles'),{timeout:25000}).toBe(true);
  await expect.poll(() => hasLayer(page,'fs-province-lines'),{timeout:15000}).toBe(true);
  await expect.poll(() => page.evaluate(() =>
    window.__floodscopeMap?.getLayoutProperty('fs-base-layer-satellite','visibility')))
    .toBe('visible');

  await page.getByRole('link',{name:'Data library'}).click();
  await page.locator('input[type="file"]').setInputFiles({
    name:'test-boundary.geojson',mimeType:'application/geo+json',
    buffer:Buffer.from(JSON.stringify(polyCollection))
  });
  await expect(page.getByText('test-boundary.geojson')).toBeVisible();
  await page.getByRole('link',{name:'Map',exact:true}).click();
  await page.getByRole('button',{name:'Weather',exact:true}).click();
  await page.getByRole('tab',{name:'Monitor'}).click();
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
    window.__floodscopeMap?.getLayoutProperty('fs-base-layer-satellite','visibility')))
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
  await page.goto('http://127.0.0.1:5173/?monitor=1',{waitUntil:'domcontentloaded'});
  await expect.poll(() => hasLayer(page,'fs-npl-point-circles'),{timeout:25000}).toBe(true);
  await page.getByRole('button',{name:'Geographic filter'}).click();
  await page.getByRole('button',{name:'Select Province'}).click();
  await page.getByRole('option',{name:'Bagmati'}).click();
  await expect.poll(() => hasLayer(page,'fs-admin-selected-outline')).toBe(true);
  await expect.poll(() => page.getByText('Selected area weather').count()).toBe(1);
  await page.getByRole('tab',{name:'Forecast'}).click();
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

test('default dashboard opens on satellite centered on the historical flood corridor', async ({page}) => {
  await mockServices(page);
  await mockDefaultFloodStudy(page);
  await page.goto('http://127.0.0.1:5173/',{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('button',{name:'Event'})).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('heading',{name:'Event brief'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Bhotekoshi–Trishuli 2026'})).toBeVisible();
  await expect.poll(() => page.evaluate(() =>
    window.__floodscopeMap?.getLayoutProperty('fs-base-layer-satellite','visibility')))
    .toBe('visible');
  await expect.poll(() => page.evaluate(() =>
    window.__floodscopeMap?.getLayoutProperty('fs-historical-footprint-line','visibility')))
    .toBe('visible');
  await expect.poll(() => page.evaluate(() => window.__floodscopeMap?.getCenter().lng)).toBeGreaterThan(84.8);
  const center=await page.evaluate(() => {
    const center=window.__floodscopeMap?.getCenter();
    return center ? {longitude:center.lng,latitude:center.lat} : null;
  });
  expect(center.longitude).toBeGreaterThan(84.8);
  expect(center.longitude).toBeLessThan(85.6);
  expect(center.latitude).toBeGreaterThan(27.6);
  expect(center.latitude).toBeLessThan(28.5);
});

test('exposure toggles and building susceptibility colors survive map-style reloads', async ({page}) => {
  await mockServices(page);
  await mockDefaultFloodStudy(page);
  await page.route('**/api/exposure', route => route.fulfill({
    status:200,contentType:'application/json',body:JSON.stringify(analyticsReport)
  }));
  await page.route('**/api/exposure/layers/**', route => route.fulfill({
    status:200,contentType:'application/geo+json',
    body:JSON.stringify({type:'FeatureCollection',features:[]})
  }));
  await page.goto('http://127.0.0.1:5173/',{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Layers',exact:true}).click();
  await expect.poll(()=>hasLayer(page,'ex-reaches')).toBe(true);

  const layerToggles=[
    ['Reach shading','ex-reaches'],
    ['UNOSAT coverage boundary','ex-coverage'],
    ['Observed impact','ex-impact'],
    ['Main river','ex-river'],
    ['Road network','ex-roads'],
    ['Exposed road sections','ex-exposedRoads'],
    ['Building footprints','ex-buildings']
  ];
  for (const [label,layer] of layerToggles) {
    const toggle=page.getByRole('checkbox',{name:label});
    await toggle.uncheck();
    await expect.poll(()=>page.evaluate(id =>
      window.__floodscopeMap?.getLayoutProperty(id,'visibility'),layer)).toBe('none');
    await toggle.check();
    await expect.poll(()=>page.evaluate(id =>
      window.__floodscopeMap?.getLayoutProperty(id,'visibility'),layer)).toBe('visible');
  }

  await expect.poll(()=>page.evaluate(() =>
    window.__floodscopeMap?.getPaintProperty('ex-buildings','fill-color')?.[0]))
    .toBe('match');
  const classColorExpression=await page.evaluate(() =>
    window.__floodscopeMap?.getPaintProperty('ex-buildings','fill-color'));
  expect(classColorExpression[1]).toEqual(['get','susceptibility_class']);
  for (const color of ['#4b94bd','#5eaa99','#ebc35e','#dd8b4f','#b65356'])
    expect(classColorExpression).toContain(color);

  await page.evaluate(() => window.__floodscopeMap?.setStyle({
    version:8,sources:{},
    layers:[{id:'exposure-style-reload-test',type:'background',
      paint:{'background-color':'#26384d'}}]
  }));
  await expect.poll(()=>hasLayer(page,'ex-reaches')).toBe(true);
  await expect.poll(()=>page.evaluate(() =>
    window.__floodscopeMap?.getLayoutProperty('ex-reaches','visibility'))).toBe('visible');
  await page.getByRole('checkbox',{name:'Reach shading'}).uncheck();
  await expect.poll(()=>page.evaluate(() =>
    window.__floodscopeMap?.getLayoutProperty('ex-reaches','visibility'))).toBe('none');
});

test('retrospective Flood panel displays model tiles, mapped footprint and real output metadata', async ({page}) => {
  await mockServices(page);
  const event = {
    id:'bhotekoshi-2026', date:'2026-08-26', title:'Bhotekoshi–Trishuli 2026',
    subtitle:'Retrospective susceptibility and mapped impact',model:'XGBoost',
    crs:'EPSG:32645',resolution_m:30,
    domain:'1.5 km corridor, HAND <= 150 m', bbox:[84.9,27.5,85.9,28.45],
    model_metrics:{spatial_cv_pr_auc:.96315,spatial_cv_roc_auc:.982747,
      spatial_cv_brier:.048365, validation:'Spatial held-out blocks'},
    building_validation:{mapped_buildings_in_domain:11564,
      polygon_buildings_used_for_overlap_validation:8337,
      footprint_intersected_buildings:1384},
    classes:[
      {id:1,name:'Very low',color:'#4b94bd',range:'[0,.2)',area_km2:61.6608,n_cells:68512},
      {id:2,name:'Low',color:'#5eaa99',range:'[.2,.4)',area_km2:2.0376,n_cells:2264},
      {id:3,name:'Moderate',color:'#ebc35e',range:'[.4,.6)',area_km2:1.6506,n_cells:1834},
      {id:4,name:'High',color:'#dd8b4f',range:'[.6,.8)',area_km2:1.8819,n_cells:2091},
      {id:5,name:'Very high',color:'#b65356',range:'[.8,1]',area_km2:18.3528,n_cells:20392}
    ],
    layers:{
      susceptibility:{label:'Susceptibility',type:'raster_xyz',url_template:'/api/flood/tiles/{z}/{x}/{y}.png'},
      footprint:{label:'Mapped footprint',type:'geojson',url:'/api/flood/footprint'}
    },
    source:{repository:'AarogyaPandey/bhotekoshi-2026-flash-flood-ml',
      commit:'d6a1f66bef1e885a2c210d888e12c47d879051c5',root:'updated_code_block'},
    method_note:'Research only'
  };
  await page.route('**/api/flood/event', route => route.fulfill({
    status:200, contentType:'application/json', body:JSON.stringify(event)
  }));
  await page.route('**/api/flood/footprint', route => route.fulfill({
    status:200, contentType:'application/json',body:JSON.stringify(polyCollection)
  }));
  const blankPNG=Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Yjt0a8AAAAASUVORK5CYII=', 'base64');
  await page.route('**/api/flood/tiles/**', route => route.fulfill({
    status:200,contentType:'image/png',body:blankPNG
  }));
  await page.route('**/api/flood/predictors', route => route.fulfill({
    status:200,contentType:'application/json',
    body:JSON.stringify({predictors:[{
      id:'hand',label:'HAND',units:'m',description:'Height above nearest drainage.',
      min:0,max:35,palette:['#174a70','#3286a0','#74b9a2','#d5dca0','#fbebad'],categories:[]
    }]})
  }));
  await page.route('**/api/flood/predictors/**', route => route.fulfill({
    status:200,contentType:'image/png',body:blankPNG
  }));
  await page.route('**/api/exposure', route => route.fulfill({
    status:200,contentType:'application/json',body:JSON.stringify({
      map:{type:'FeatureCollection',features:[{
        type:'Feature',properties:{reach_id:'R010',building_exposure_pct:12.5},
        geometry:regionPolygon
      }]},
      summary:{}
    })
  }));
  await page.route('**/api/exposure/layers/**', route => route.fulfill({
    status:200,contentType:'application/geo+json',
    body:JSON.stringify({type:'FeatureCollection',features:[]})
  }));
  const errors=[];
  page.on('pageerror', error=>errors.push(error.message));
  await page.goto('http://127.0.0.1:5173/',{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Event'}).click();
  await expect(page.getByText('Bhotekoshi–Trishuli 2026')).toBeVisible();
  await expect(page.getByText('0.963')).toBeVisible();
  await expect(page.getByText('1,384')).toBeVisible();
  await expect.poll(()=>hasLayer(page,'fs-flood-classes'),{timeout:12000}).toBe(true);
  await expect.poll(()=>hasLayer(page,'fs-historical-footprint-line')).toBe(true);
  await expect(page.getByText('Susceptibility class · 30 m')).toBeVisible();
  await page.getByRole('button',{name:'Layers',exact:true}).click();
  await expect(page.getByRole('checkbox',{name:'Show model susceptibility'})).toBeChecked();
  await expect.poll(() => page.evaluate(() =>
    window.__floodscopeMap?.getPaintProperty('fs-historical-footprint-fill','fill-opacity')))
    .toBeLessThan(0.1);
  await page.getByRole('checkbox',{name:'Show model susceptibility'}).uncheck();
  await expect.poll(() => page.evaluate(() =>
    window.__floodscopeMap?.getLayoutProperty('fs-flood-classes','visibility')))
    .toBe('none');
  await expect(page.getByText('Susceptibility class · 30 m')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() =>
    window.__floodscopeMap?.getPaintProperty('fs-historical-footprint-fill','fill-opacity')))
    .toBe(0.17);
  await page.getByRole('checkbox',{name:'Show model susceptibility'}).check();
  await expect.poll(() => page.evaluate(() =>
    window.__floodscopeMap?.getLayoutProperty('fs-flood-classes','visibility')))
    .toBe('visible');
  await expect.poll(() => page.evaluate(() =>
    window.__floodscopeMap?.getPaintProperty('fs-historical-footprint-fill','fill-opacity')))
    .toBeLessThan(0.1);
  await page.getByLabel('Terrain predictor',{exact:true}).first().click();
  await page.getByRole('button',{name:'HAND',exact:true}).click();
  await expect.poll(()=>hasLayer(page,'fs-flood-predictor')).toBe(true);
  await expect.poll(() => page.evaluate(() =>
    window.__floodscopeMap?.getLayoutProperty('fs-flood-predictor','visibility')))
    .toBe('visible');
  const predictorTiles=await page.evaluate(() =>
    window.__floodscopeMap?.getSource('fs-flood-predictor-source')?.serialize().tiles?.[0]);
  expect(predictorTiles).toContain('/api/flood/predictors/hand/tiles/');
  await page.getByRole('checkbox',{name:'Show model susceptibility'}).uncheck();
  await expect.poll(() => page.evaluate(() =>
    window.__floodscopeMap?.getLayoutProperty('fs-flood-classes','visibility')))
    .toBe('none');
  await page.getByLabel('Terrain predictor',{exact:true}).first().click();
  await page.getByRole('button',{name:'Off · study basemap',exact:true}).click();
  await expect.poll(() => page.evaluate(() =>
    window.__floodscopeMap?.getLayer('fs-flood-predictor') === undefined))
    .toBe(true);
  await page.getByRole('checkbox',{name:'Show model susceptibility'}).check();
  await expect.poll(() => page.evaluate(() =>
    window.__floodscopeMap?.getLayoutProperty('fs-flood-classes','visibility')))
    .toBe('visible');
  const terrain=page.getByRole('checkbox',{name:/Mountain hillshade/});
  await expect(terrain).toBeVisible();
  const dem = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const texture = canvas.getContext('2d');
    for (let i = 0; i < 256; i++) {
      texture.fillStyle = `rgb(132,${i},0)`;
      texture.fillRect(i, 0, 1, 256);
    }
    return canvas.toDataURL().split(',')[1];
  });
  await page.route('**/terrarium/**', route => route.fulfill({
    contentType:'image/png',body:Buffer.from(dem,'base64'),
  }));
  const tileResponse = page.waitForResponse(response => response.url().includes('/terrarium/') && response.ok());
  await terrain.check();
  await tileResponse;
  await expect.poll(() => page.evaluate(() => window.__floodscopeMap?.getLayer('ex-shade')?.type))
    .toBe('hillshade');
  await expect.poll(() => page.evaluate(() =>
    window.__floodscopeMap?.getLayoutProperty('ex-shade','visibility')))
    .toBe('visible');
  await expect.poll(() => page.evaluate(() =>
    Boolean(window.__floodscopeMap?.getTerrain()))).toBe(false);
  const zoomBefore=await page.evaluate(() => window.__floodscopeMap?.getZoom());
  await page.getByRole('button',{name:'Zoom in'}).click();
  await expect.poll(() => page.evaluate(() =>
    window.__floodscopeMap?.getZoom())).toBeGreaterThan(zoomBefore);
  await terrain.uncheck();
  await expect.poll(() => page.evaluate(() =>
    window.__floodscopeMap?.getLayoutProperty('ex-shade','visibility')))
    .toBe('none');
  await expect.poll(()=>hasLayer(page,'ex-blocks')).toBe(true);
  await expect(page.getByLabel('Building colors',{exact:true}).first()).toContainText('Model susceptibility');
  await page.getByRole('button',{name:'Explore 3D buildings'}).click();
  await expect.poll(() => page.evaluate(() =>
    window.__floodscopeMap?.getLayoutProperty('ex-blocks','visibility')))
    .toBe('visible');
  expect(await page.evaluate(() =>
    window.__floodscopeMap?.getPaintProperty('ex-blocks','fill-extrusion-vertical-gradient')))
    .toBe(false);
  expect(await page.evaluate(() =>
    window.__floodscopeMap?.getPaintProperty('ex-building-casing','line-color')))
    .toBe('#fffdf8');
  expect(await page.evaluate(() =>
    window.__floodscopeMap?.getPaintProperty('ex-building-casing','line-opacity')))
    .toBeGreaterThan(0.9);
  expect(await page.evaluate(() =>
    window.__floodscopeMap?.getPaintProperty('ex-building-outline','line-color')))
    .toBe('#172b3d');
  await expect.poll(() => page.evaluate(() =>
    window.__floodscopeMap?.getLayoutProperty('ex-building-outline','visibility')))
    .toBe('none');
  await expect.poll(() => page.evaluate(() =>
    window.__floodscopeMap?.getLayoutProperty('ex-building-casing','visibility')))
    .toBe('none');
  await page.getByRole('button',{name:'Return to 2D'}).click();
  await expect.poll(() => page.evaluate(() =>
    window.__floodscopeMap?.getLayoutProperty('ex-building-outline','visibility')))
    .toBe('visible');
  await page.getByRole('button',{name:'Switch to dark mode'}).click();
  expect(await hasLayer(page,'fs-flood-classes')).toBe(true);
  expect(await hasLayer(page,'fs-historical-footprint-line')).toBe(true);
  await page.getByRole('button',{name:'Weather',exact:true}).click();
  await page.getByRole('tab',{name:'Monitor'}).click();
  await expect.poll(() => page.evaluate(() =>
    window.__floodscopeMap?.getLayoutProperty('fs-flood-classes','visibility')))
    .toBe('none');
  await page.screenshot({path:'test-results/flood-view-v9.png',fullPage:true});
  expect(errors).toEqual([]);
});

test('terrain predictor remains visible when retrospective event metadata is unavailable', async ({page}) => {
  await mockServices(page);
  const unavailable = route => route.fulfill({
    status:503,contentType:'application/json',body:JSON.stringify({detail:'temporarily unavailable'})
  });
  await page.route('**/api/flood/event', unavailable);
  await page.route('**/api/flood/footprint', unavailable);
  await page.route('**/api/flood/predictors', route => route.fulfill({
    status:200,contentType:'application/json',
    body:JSON.stringify({predictors:[{
      id:'hand',label:'HAND',units:'m',description:'Height above nearest drainage.',
      min:0,max:35,palette:['#174a70','#3286a0','#74b9a2','#d5dca0','#fbebad'],categories:[]
    }]})
  }));
  await page.route('**/api/flood/predictors/**', route => route.fulfill({
    status:200,contentType:'image/png',
    body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Yjt0a8AAAAASUVORK5CYII=', 'base64')
  }));
  await page.route('**/api/exposure', route => route.fulfill({
    status:503,contentType:'application/json',body:JSON.stringify({detail:'unavailable'})
  }));
  await page.route('**/api/exposure/layers/**', route => route.fulfill({
    status:200,contentType:'application/geo+json',
    body:JSON.stringify({type:'FeatureCollection',features:[]})
  }));

  await page.goto('http://127.0.0.1:5173/?layers=1',{waitUntil:'domcontentloaded'});
  const selector=page.getByLabel('Terrain predictor',{exact:true}).first();
  await expect(selector).toBeVisible();
  await selector.click();
  await page.getByRole('button',{name:'HAND',exact:true}).click();
  await expect.poll(()=>hasLayer(page,'fs-flood-predictor'),{timeout:12000}).toBe(true);
  await expect(page.getByText('How the color scale works')).toBeVisible();
  await expect(page.getByText(/middle 96%/)).not.toBeVisible();
});

test('rainfall archive shows UTC daily context and non-attribution caveat', async ({page}) => {
  await mockServices(page);
  await page.goto('http://127.0.0.1:5173/?archive=1',{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('tab',{name:'Rainfall archive'})).toHaveAttribute('aria-selected','true');
  await expect(page.getByRole('heading',{name:'Rainfall around 2026-08-26 UTC'})).toBeVisible();
  await expect(page.getByText(/does not attribute or predict flooding/i)).toBeVisible();
});

test('spatial-pattern reach links synchronize the reach map selection', async ({page}) => {
  await page.route('**/api/exposure', route => route.fulfill({
    status:200,contentType:'application/json',body:JSON.stringify(analyticsReport)
  }));
  await page.goto('http://127.0.0.1:5173/analytics/spatial-pattern',{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('heading',{name:'Local Moran’s I by reach'})).toBeVisible();
  await page.getByText('Show reach statistics', {exact:false}).click();
  await page.getByRole('link',{name:'R010',exact:true}).click();
  await expect(page).toHaveURL(/\/analytics\/exposure\?reach=R010#reach-map$/);
  await expect(page.getByRole('slider',{name:'River reach from upstream to downstream'})).toHaveAttribute('aria-valuetext','R010');
  await expect(page.getByRole('heading',{name:'R010 · reach details'})).toBeVisible();
  await page.route('**/api/exposure/river-profile', route => route.fulfill({json:{
    source:'fixture',resolution_m:30,route_length_km:10,terrain_half_width_m:100,
    offsets_m:[-100,0,100],surface_elevations_m:[[210,200,210],[195,180,195],[170,150,170]],
    points:[0,7.5,10].map((distance_km,index)=>({
      distance_km,longitude:85.25,latitude:27.9-index*.01,elevation_m:200-index*20,
    })),
  }}));
  await page.getByRole('button',{name:'Load 3D'}).click();
  const position=page.getByRole('slider',{name:'Route position along the mapped river'});
  await expect(position).toHaveAttribute('aria-valuetext',/7.5 km downstream/);
  const canvas=await page.locator('.ex-terrain-canvas').boundingBox();
  const controls=await page.locator('.ex-terrain-control-panel').boundingBox();
  expect(controls.x).toBeGreaterThanOrEqual(canvas.x+canvas.width);
  await page.getByRole('link',{name:/Open R010 on the main map/}).click();
  await expect(page).toHaveURL(/layers=1&reach=R010$/);
  const reachSlider = page.getByRole('slider',{name:'River reach from upstream to downstream'});
  await expect(reachSlider).toHaveAttribute('aria-valuetext','R010');
  await reachSlider.focus();
  await page.keyboard.press('Home');
  await expect(reachSlider).toHaveAttribute('aria-valuetext','Entire corridor');
});
