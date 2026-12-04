window.RaktoMap = (() => {
  const EARTH_RADIUS_KM = 6371;
  const DEFAULT_RADIUS_KM = 5;
  const MAX_RADIUS_KM = 25;

  let map = null;
  let hospitalsLayer = null;
  let donorsLayer = null;
  let radiusLayer = null;
  let pinLayer = null;
  let onHospitalPick = null;
  let onPinDrop = null;
  let currentCenter = null;
  let currentRadiusKm = DEFAULT_RADIUS_KM;
  let lastHospitalRenderCenter = null;
  let lastHospitalRenderRadius = null;
  let hospIcon = null;

  function toRad(deg) {
    return (deg * Math.PI) / 180;
  }

  function haversineKm(lat1, lng1, lat2, lng2) {
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  function isValidCenter(center) {
    return (
      center &&
      Number.isFinite(Number(center.lat)) &&
      Number.isFinite(Number(center.lng))
    );
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function init(containerId, callbacks = {}) {
    onHospitalPick = callbacks.onHospitalPick || null;
    onPinDrop = callbacks.onPinDrop || null;

    if (map) {
      map.invalidateSize();
      return map;
    }

    if (typeof L === 'undefined') {
      console.error('Leaflet library failed to load.');
      return null;
    }

    if (L.Icon && L.Icon.Default) {
      L.Icon.Default.imagePath = '/lib/leaflet/images/';
    }

    map = L.map(containerId, { zoomControl: true }).setView([23.765, 90.395], 7);

    const googleStreets = L.tileLayer('https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
      maxZoom: 20,
      attribution: '&copy; Google Maps',
    });
    const osmLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    });
    const googleHybrid = L.tileLayer('https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', {
      maxZoom: 20,
      attribution: '&copy; Google Satellite',
    });

    googleStreets.addTo(map);
    googleStreets.on('tileerror', () => {
      if (!map.hasLayer(osmLayer)) {
        osmLayer.addTo(map);
      }
    });

    L.control.layers(
      { 'Google Maps': googleStreets, 'OpenStreetMap': osmLayer, 'Satellite': googleHybrid },
      null,
      { position: 'topright' }
    ).addTo(map);

    hospitalsLayer = L.layerGroup().addTo(map);
    radiusLayer = L.layerGroup().addTo(map);
    donorsLayer = L.layerGroup().addTo(map);
    pinLayer = L.layerGroup().addTo(map);

    map.on('click', (e) => {
      const { lat, lng } = e.latlng;
      setCustomPin(lat, lng, 'Dropped Search Pin');
      if (onPinDrop) onPinDrop(lat, lng);
    });

    if (Array.isArray(window.RaktoHospitals) && window.RaktoHospitals.length) {
      renderHospitals(window.RaktoHospitals);
    }

    setTimeout(() => map && map.invalidateSize(), 150);
    setTimeout(() => map && map.invalidateSize(), 500);
    window.addEventListener('resize', () => {
      if (map) map.invalidateSize();
    });

    return map;
  }

  function renderHospitals(hospitals, center = currentCenter, maxRangeKm = currentRadiusKm) {
    window.RaktoHospitals = hospitals || [];
    if (isValidCenter(center)) {
      currentCenter = { lat: Number(center.lat), lng: Number(center.lng) };
    }
    const clampedRange = Math.min(MAX_RADIUS_KM, Math.max(1, Number(maxRangeKm) || DEFAULT_RADIUS_KM));
    currentRadiusKm = clampedRange;
    if (!hospitalsLayer) return;
    hospitalsLayer.clearLayers();
    lastHospitalRenderCenter = currentCenter ? { ...currentCenter } : null;
    lastHospitalRenderRadius = clampedRange;
    if (currentCenter) {
      renderRadiusCircle(currentCenter, clampedRange);
    }

    if (!hospIcon) {
      hospIcon = L.divIcon({
        className: 'rl-hosp-pin',
        html: `<div style="width:28px;height:28px;border-radius:9px;background:#14594D;color:#fff;display:grid;place-items:center;font-weight:800;font-size:13px;border:2px solid #fff;box-shadow:0 4px 12px rgba(9,47,43,.32);">H</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
    }

    const visibleHospitals = window.RaktoHospitals.filter((h) => {
      const lat = Number(h.lat);
      const lng = Number(h.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
      if (!currentCenter) return true;
      return haversineKm(currentCenter.lat, currentCenter.lng, lat, lng) <= clampedRange;
    });

    visibleHospitals.forEach((h) => {
      const marker = L.marker([Number(h.lat), Number(h.lng)], { icon: hospIcon });
      const popupEl = document.createElement('div');
      popupEl.innerHTML = `
        <div style="min-width:220px;font-family:inherit;">
          <strong style="color:#092F2B;display:block;margin-bottom:2px;">${esc(h.name)}</strong>
          <small style="color:#5A706B;display:block;margin-bottom:6px;">${esc(h.name_bn || '')}</small>
          <div style="font-size:12px;margin-bottom:8px;color:#263C38;">${esc(h.address || h.area_name || '')}</div>
          <button type="button" data-pick-hosp="${h.id}" style="width:100%;padding:8px 10px;border:none;border-radius:9px;background:#F04452;color:#fff;font-weight:700;cursor:pointer;">
            Search Donors Around Here
          </button>
        </div>
      `;
      popupEl.querySelector('[data-pick-hosp]').addEventListener('click', () => {
        if (onHospitalPick) onHospitalPick(h);
        marker.closePopup();
      });
      marker.bindPopup(popupEl);
      marker.bindTooltip(`${h.name}`, { direction: 'top' });
      marker.addTo(hospitalsLayer);
    });
  }

  function syncHospitalCenter(lat, lng, radiusKm = currentRadiusKm) {
    if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return;
    const next = { lat: Number(lat), lng: Number(lng) };
    const nextRadius = Math.min(MAX_RADIUS_KM, Math.max(1, Number(radiusKm) || currentRadiusKm));
    const changed =
      !lastHospitalRenderCenter ||
      lastHospitalRenderCenter.lat !== next.lat ||
      lastHospitalRenderCenter.lng !== next.lng ||
      lastHospitalRenderRadius !== nextRadius;
    currentCenter = next;
    currentRadiusKm = nextRadius;
    if (changed && hospitalsLayer && Array.isArray(window.RaktoHospitals) && window.RaktoHospitals.length) {
      renderHospitals(window.RaktoHospitals, currentCenter, currentRadiusKm);
    }
  }

  function setCustomPin(lat, lng, label = 'Search Center') {
    syncHospitalCenter(lat, lng);
    if (!pinLayer) return;
    pinLayer.clearLayers();
    L.circleMarker([lat, lng], {
      radius: 8,
      color: '#065F46',
      fillColor: '#10B981',
      fillOpacity: 0.95,
      weight: 3,
    })
      .bindTooltip(label, { permanent: false, direction: 'top' })
      .addTo(pinLayer);
  }

  function renderRadiusCircle(center = currentCenter, radiusKm = currentRadiusKm, { fitBounds = false, label = null } = {}) {
    if (!map || !radiusLayer || !isValidCenter(center)) return null;
    const clampedRadius = Math.min(MAX_RADIUS_KM, Math.max(1, Number(radiusKm) || DEFAULT_RADIUS_KM));
    const cLat = Number(center.lat);
    const cLng = Number(center.lng);
    radiusLayer.clearLayers();
    const circle = L.circle([cLat, cLng], {
      radius: clampedRadius * 1000,
      color: '#F04452',
      weight: 2,
      fillColor: '#F04452',
      fillOpacity: 0.08,
    }).addTo(radiusLayer);

    setCustomPin(cLat, cLng, label || `Search Center (${clampedRadius} km)`);
    if (fitBounds) {
      map.fitBounds(circle.getBounds(), { padding: [24, 24], maxZoom: 14 });
    }
    return circle;
  }

  function focusArea(lat, lng, label = 'Selected Area') {
    if (!map || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return;
    const nextCenter = { lat: Number(lat), lng: Number(lng) };
    renderRadiusCircle(nextCenter, currentRadiusKm, { label });
    map.flyTo([nextCenter.lat, nextCenter.lng], 13, { duration: 0.7 });
  }

  function renderSearchResults({ center, radiusKm, donors }) {
    if (!map || !donorsLayer || !radiusLayer) return;
    const clampedRadius = Math.min(MAX_RADIUS_KM, Math.max(1, Number(radiusKm) || DEFAULT_RADIUS_KM));
    syncHospitalCenter(center?.lat, center?.lng, clampedRadius);
    donorsLayer.clearLayers();

    if (center && Number.isFinite(center.lat) && Number.isFinite(center.lng)) {
      renderRadiusCircle(center, clampedRadius, { fitBounds: true });
    }

    (donors || []).forEach((d) => {
      const color = d.isExactMatch ? '#F04452' : '#D97706';
      const icon = L.divIcon({
        className: 'rl-donor-pin',
        html: `<div style="padding:2px 6px;border-radius:999px;background:${color};color:#fff;font-family:'JetBrains Mono',monospace;font-weight:700;font-size:11px;border:2px solid #fff;box-shadow:0 3px 8px rgba(0,0,0,.28);white-space:nowrap;">${esc(d.bloodGroup)}</div>`,
        iconSize: [34, 24],
        iconAnchor: [17, 12],
      });

      const contactLine = d.directPhone
        ? `<strong style="color:#15803D;">Phone: ${esc(d.directPhone)}</strong>`
        : d.girlsPrivacyShield
        ? `<em style="color:#0F766E;">Girls' Privacy Shield Active — Click Notify</em>`
        : `<em style="color:#15803D;">Contact hidden — Click Notify</em>`;

      L.marker([d.lat, d.lng], { icon })
        .bindPopup(
          `<div style="font-size:13px;">
            <strong>${esc(d.donorRef)} (${esc(d.bloodGroup)})</strong><br/>
            Area: ${esc(d.areaName)} (~${d.distanceKm} km)<br/>
            Rank Score: ${d.rankScore} | Donations: ${d.successfulDonations}<br/>
            ${contactLine}
          </div>`
        )
        .addTo(donorsLayer);
    });
  }

  function invalidate() {
    if (map) setTimeout(() => map.invalidateSize(), 120);
  }

  return {
    init,
    renderHospitals,
    renderSearchResults,
    setRadiusCircle: renderRadiusCircle,
    setCustomPin,
    focusArea,
    invalidate,
  };
})();
