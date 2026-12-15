import { useEffect, useLayoutEffect, useRef } from "react";
import { DomEvent } from "leaflet";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { completedPath, formatDuration } from "../utils/routeProgress";

const fromLatLng = ([lat, lng]) => [lng, lat];
const routeLine = (route) => ({
  type: "Feature",
  geometry: { type: "LineString", coordinates: route.points.map(fromLatLng) },
  properties: {},
});

function styleDrivingMap(map, layers, dark) {
  for (const { id, type, layout, "source-layer": source } of layers) {
    // Keep street names prominent while following a route.
    if (source === "poi" && type === "symbol") map.setLayoutProperty(id, "visibility", "none");
    if (!dark) continue;
    if (type === "background") map.setPaintProperty(id, "background-color", "#182330");
    if (type === "line" && source === "transportation") {
      map.setPaintProperty(id, "line-color", /casing|outline/.test(id) ? "#24344a" : "#475a72");
    }
    if (type === "symbol" && layout?.["text-field"]) {
      map.setPaintProperty(id, "text-color", "#d6e1ed");
      map.setPaintProperty(id, "text-halo-color", "#172333");
    }
  }
}

function createCamera(map, LngLatBounds) {
  const adjusting = () => map.isZooming() || map.touchPitch.isActive() || map.dragRotate.isActive();
  return {
    resize: () => map.resize(),
    view: () => {
      const canvas = map.getCanvas();
      const { lat, lng } = map.unproject([canvas.clientWidth / 2, canvas.clientHeight / 2]);
      return { center: [lat, lng], zoom: map.getZoom() + 1, pitch: map.getPitch() };
    },
    restore: ({ center, zoom }) => map.jumpTo({
      center: fromLatLng(center), zoom: zoom - 1, padding: { top: 0, bottom: 0, left: 0, right: 0 },
    }),
    fit: (points, padding) => {
      const bounds = new LngLatBounds();
      points.forEach((point) => bounds.extend(fromLatLng(point)));
      map.jumpTo({ pitch: 0, bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 } });
      map.fitBounds(bounds, { padding, duration: 0, maxZoom: map.getMaxZoom() });
    },
    zoomBy: (delta) => map.zoomTo(map.getZoom() + delta, { duration: 180 }, { zoomButton: true }),
    setPitch: (pitch) => map.setPitch(pitch),
    rotate: (bearing) => {
      if (!adjusting() && map.getBearing() !== bearing) {
        map.rotateTo(bearing, { duration: 160 });
      }
    },
    follow: (position, padding, { bearing = map.getBearing(), pitch = map.getPitch(), zoom }) => {
      if (zoom == null && adjusting()) return;
      map.jumpTo({
        center: fromLatLng(position), padding, bearing, pitch,
        zoom: zoom == null ? map.getZoom() : zoom - 1,
      });
    },
  };
}

export default function ReportNavigation3D({
  route, remaining, destination, position, heading, theme, navigating, tracking, accuracy,
  ready, camera, onReady, onFailure, onReport,
}) {
  const containerRef = useRef(null);
  const latest = useRef(null);
  const updateRef = useRef(null);
  useLayoutEffect(() => {
    latest.current = { route, remaining, destination, position, heading, navigating, tracking, accuracy, camera, onReady, onFailure, onReport };
  });

  useEffect(() => {
    const container = containerRef.current;
    const contractor = Boolean(theme);
    const style = contractor ? (theme === "dark" ? "dark" : "bright") : "fiord";
    const routeColor = style === "bright" ? "#318bff" : "#57b5ff";
    DomEvent.disableClickPropagation(container);
    DomEvent.disableScrollPropagation(container);
    let disposed = false;
    let loaded = false;
    let map;
    const fail = () => {
      if (disposed) return;
      latest.current.onFailure();
    };
    const timeout = setTimeout(fail, 18_000);

    async function start() {
      try {
        const [{ Map, Marker, LngLatBounds, setWorkerUrl }] = await Promise.all([
          import("maplibre-gl"), import("maplibre-gl/dist/maplibre-gl.css"),
        ]);
        if (disposed) return;
        // Vite hashes the worker asset separately from the lazy MapLibre chunk.
        setWorkerUrl(workerUrl);
        const { center, zoom } = latest.current.camera.view();
        map = new Map({
          container,
          style: `https://tiles.openfreemap.org/styles/${style}`,
          ...(contractor && {
            attributionControl: false, bearingSnap: 0,
            scrollZoom: { around: "center" }, touchZoomRotate: { around: "center" },
            dragRotate: { around: "center", movement: "linear" },
          }),
          center: fromLatLng(center),
          zoom: zoom - 1,
          renderWorldCopies: false,
        });
        map.on("webglcontextlost", fail);
        map.on("error", () => { if (!loaded) fail(); });
        if (contractor) {
          map.on("dragstart", ({ originalEvent }) => {
            if (originalEvent && !(originalEvent.touches?.length > 1)) latest.current.camera.pause();
          });
          map.on("rotatestart", ({ originalEvent }) => {
            if (originalEvent) latest.current.camera.onRotate();
          });
          map.on("rotate", () => container.parentElement?.style.setProperty("--drive-north", `${-map.getBearing()}deg`));
          map.on("pitchend", () => latest.current.camera.setTilted(map.getPitch() > 0));
          map.on("moveend", ({ originalEvent, zoomButton }) => {
            if (originalEvent || zoomButton) requestAnimationFrame(() => {
              if (!disposed && !map.isMoving()) latest.current.camera.onMoveEnd();
            });
          });
        } else {
          for (const event of ["dragstart", "rotatestart", "pitchstart", "zoomstart"]) {
            map.on(event, ({ originalEvent }) => { if (originalEvent) latest.current.camera.pause(); });
          }
        }
        map.once("load", () => {
          if (disposed) return;
          try {
            const { sources, layers } = map.getStyle();
            if (contractor) styleDrivingMap(map, layers, theme === "dark");
            const buildings = Object.keys(sources).find((id) => sources[id].type === "vector");
            if (buildings) {
              map.addLayer({
                id: "report-3d-buildings", type: "fill-extrusion", source: buildings,
                "source-layer": "building", minzoom: 15,
                paint: {
                  "fill-extrusion-color": style === "bright" ? "#d5d8de" : "#536679",
                  "fill-extrusion-opacity": contractor ? 0.5 : 1,
                  "fill-extrusion-height": ["coalesce", ["get", "render_height"], 0],
                  "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
                },
              }, layers.find((layer) => layer.type === "symbol")?.id);
            }
            map.addSource("report-navigation", { type: "geojson", lineMetrics: true, data: routeLine(latest.current.route) });
            const outline = contractor ? "#124898" : "#111c2b";
            for (const [id, color, width] of [["report-route-outline", outline, 10], ["report-route-3d", routeColor, 6]]) {
              map.addLayer({
                id, type: "line", source: "report-navigation",
                layout: { "line-join": "round", "line-cap": "round" },
                paint: { "line-color": color, "line-width": width },
              });
            }
            const marker = (kind, label) => {
              const pin = contractor && kind === "destination";
              const element = document.createElement(pin ? "button" : "div");
              if (pin) {
                element.type = "button";
                element.onclick = () => latest.current.onReport();
              } else element.role = "img";
              element.className = `report-3d-marker ${pin ? "drive-pin" : "report-3d-" + kind}`;
              element.setAttribute("aria-label", label);
              return new Marker({ element, rotationAlignment: pin ? "viewport" : "map",
                anchor: pin ? "bottom" : "center", pitchAlignment: "viewport" });
            };
            marker("destination", "Report pin").setLngLat(fromLatLng(latest.current.destination)).addTo(map);
            const worker = marker("position", "Your location");
            const origin = marker("origin", "Starting point");
            const dot = worker.getElement();
            const sizeAccuracy = () => {
              const { accuracy, position, tracking } = latest.current;
              if (!accuracy || !position || tracking) {
                dot.style.removeProperty("--accuracy-size");
                return;
              }
              // A MapLibre world is 512 pixels wide at zoom zero.
              const metersPerPixel = 40075017 * Math.cos(position[0] * Math.PI / 180) / (512 * 2 ** map.getZoom());
              dot.style.setProperty("--accuracy-size", `${2 * accuracy / metersPerPixel}px`);
            };
            if (contractor) {
              dot.classList.remove("report-3d-position");
              dot.append(document.createElement("span"));
              map.on("zoom", sizeAccuracy);
            }
            let renderedRoute, renderedRemaining;
            let durationLabel;
            updateRef.current = () => {
              const { position, heading, route, remaining, navigating, tracking } = latest.current;
              if (remaining !== renderedRemaining) {
                map.setPaintProperty("report-route-3d", "line-gradient",
                  ["step", ["line-progress"], "#94a3b8", 1 - remaining, routeColor]);
                renderedRemaining = remaining;
              }
              if (durationLabel && (navigating || route !== renderedRoute)) {
                durationLabel.remove();
                durationLabel = null;
              }
              if (route !== renderedRoute) {
                map.getSource("report-navigation").setData(routeLine(route));
                if (contractor && !navigating && route.distance >= 100) {
                  const midpoint = completedPath(route, route.meters.at(-1) / 2).at(-1);
                  const left = midpoint[1] > (route.origin[1] + latest.current.destination[1]) / 2;
                  const label = document.createElement("div");
                  label.className = "drive-duration";
                  label.textContent = formatDuration(route.duration);
                  durationLabel = new Marker({ element: label, anchor: left ? "right" : "left", offset: [left ? -14 : 14, 0] })
                    .setLngLat(fromLatLng(midpoint)).addTo(map);
                }
                if (route.preview) origin.setLngLat(fromLatLng(route.origin)).addTo(map);
                else origin.remove();
                renderedRoute = route;
              }
              if (position) {
                if (contractor) {
                  dot.classList.toggle("drive-dot", !tracking);
                  dot.classList.toggle("drive-arrow", tracking);
                  sizeAccuracy();
                }
                worker.setLngLat(fromLatLng(position)).setRotation(contractor && !tracking ? 0 : heading);
                if (!dot.isConnected) worker.addTo(map);
              } else worker.remove();
            };
            loaded = true;
            clearTimeout(timeout);
            updateRef.current();
            latest.current.onReady(createCamera(map, LngLatBounds));
          } catch {
            fail();
          }
        });
      } catch {
        fail();
      }
    }
    start();
    return () => {
      disposed = true;
      clearTimeout(timeout);
      updateRef.current = null;
      DomEvent.off(container);
      map?.remove();
    };
  }, [theme]);

  useEffect(() => {
    updateRef.current?.();
  }, [accuracy, navigating, tracking, heading, position, route, remaining]);

  return <div className={`report-navigation-3d maplibregl-map${ready ? " is-ready" : ""}`} aria-label="3D navigation map"
    aria-hidden={!ready} ref={containerRef} />;
}
