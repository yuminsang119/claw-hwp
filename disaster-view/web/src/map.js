import L from 'leaflet';

const typeIcons = { cctv: '📹', drone: '🚁', truck: '🚒' };

export function createMap(el, cfg, { onManualEvent }) {
  const map = L.map(el).setView([cfg.center.lat, cfg.center.lon], 12);
  L.tileLayer(cfg.tileUrl, {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors',
  }).addTo(map);

  const cameraMarkers = new Map();
  const eventLayer = L.layerGroup().addTo(map);

  map.on('click', (e) => {
    const { lat, lng } = e.latlng;
    const popup = L.popup()
      .setLatLng(e.latlng)
      .setContent(
        `<div style="text-align:center">
           <b>이 지점에 수동 재난 지정</b><br/>
           <small>${lat.toFixed(5)}, ${lng.toFixed(5)}</small><br/>
           <button id="popup-create" style="margin-top:6px;padding:4px 12px;cursor:pointer">지정</button>
         </div>`
      )
      .openOn(map);
    setTimeout(() => {
      document.getElementById('popup-create')?.addEventListener('click', () => {
        map.closePopup(popup);
        onManualEvent(lat, lng);
      });
    }, 0);
  });

  return {
    map,
    setCameras(cameras) {
      for (const cam of cameras) {
        let marker = cameraMarkers.get(cam.id);
        const live = cam.state === 'live';
        const icon = L.divIcon({
          className: '',
          html: `<div style="font-size:20px;filter:${live ? 'none' : 'grayscale(1) opacity(.6)'}">${typeIcons[cam.type] || '📹'}</div>`,
          iconSize: [24, 24],
        });
        if (!marker) {
          marker = L.marker([cam.lat, cam.lon], { icon }).addTo(map).bindTooltip(cam.name);
          cameraMarkers.set(cam.id, marker);
        } else {
          marker.setIcon(icon);
        }
      }
    },
    setEvents(events, radiusM) {
      eventLayer.clearLayers();
      for (const ev of events.filter((e) => e.status === 'active')) {
        L.circle([ev.lat, ev.lon], {
          radius: radiusM,
          color: '#dc2626',
          weight: 1,
          fillOpacity: 0.08,
        }).addTo(eventLayer);
        L.marker([ev.lat, ev.lon], {
          icon: L.divIcon({ className: '', html: '<div style="font-size:24px">🚨</div>', iconSize: [28, 28] }),
        })
          .addTo(eventLayer)
          .bindTooltip(ev.title);
      }
    },
    focus(lat, lon) {
      map.setView([lat, lon], 14);
    },
  };
}
