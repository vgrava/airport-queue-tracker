import { useState, useEffect } from "react";
import { MapContainer, TileLayer, Marker, Popup, useMap } from "react-leaflet";
import L from "leaflet";
import { supabase } from "./supabaseClient";
import airportsData from "./airports.json";

// --- 1. FUNZIONE PER LE ICONE COLORATE ---
const getIcon = (avg) => {
  let color = "grey"; 
  const minutes = parseInt(avg);
  if (!isNaN(minutes)) {
    if (minutes < 15) color = "green";
    else if (minutes < 30) color = "orange";
    else color = "red";
  }
  return new L.Icon({
    iconUrl: `https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-${color}.png`,
    shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png',
    iconSize: [25, 41],
    iconAnchor: [12, 41],
    popupAnchor: [1, -34],
    shadowSize: [41, 41]
  });
};

// --- 2. COMPONENTE PER SPOSTARE LA MAPPA ---
function FlyToAirport({ coords }) {
  const map = useMap();
  useEffect(() => {
    if (coords && coords[0] && coords[1]) {
      map.flyTo(coords, 12, { duration: 1.5 });
    }
  }, [coords, map]);
  return null;
}

function App() {
  const [search, setSearch] = useState("");
  const [selectedAirport, setSelectedAirport] = useState(null);
  const [nearbyAirports, setNearbyAirports] = useState([]);
  const [activeQueueId, setActiveQueueId] = useState(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [averageTime, setAverageTime] = useState(null);

  // --- 3. EFFETTI AL CARICAMENTO ---
  useEffect(() => {
    // Recupera sessione attiva da LocalStorage
    const savedQueue = localStorage.getItem("activeQueue");
    if (savedQueue) {
      const parsed = JSON.parse(savedQueue);
      setActiveQueueId(parsed.id);
      setSelectedAirport(parsed.airport);
    }

    // Trova i 20 più vicini via GPS
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition((position) => {
        const { latitude, longitude } = position.coords;
        const sorted = [...airportsData]
          .map(airport => ({
            ...airport,
            dist: Math.sqrt(
              Math.pow(parseFloat(airport.lat) - latitude, 2) + 
              Math.pow(parseFloat(airport.lon) - longitude, 2)
            )
          }))
          .sort((a, b) => a.dist - b.dist)
          .slice(0, 20);
        setNearbyAirports(sorted);
      });
    }
  }, []);

  // --- 4. RECUPERA MEDIA TEMPI DA SUPABASE ---
  const fetchAverageTime = async (iata) => {
    if (!iata) return;
    setAverageTime("...");
    const { data } = await supabase
      .from('queues')
      .select('start_time, end_time')
      .eq('airport_iata', iata)
      .not('end_time', 'is', null);

    if (data && data.length > 0) {
      const total = data.reduce((acc, curr) => {
        return acc + (new Date(curr.end_time) - new Date(curr.start_time)) / 60000;
      }, 0);
      setAverageTime(Math.round(total / data.length));
    } else {
      setAverageTime("N/A");
    }
  };

  useEffect(() => {
    if (selectedAirport) fetchAverageTime(selectedAirport.iata);
  }, [selectedAirport]);

  // --- 5. GESTIONE CODA ---
  const handleStartQueue = async () => {
    if (!selectedAirport) return;
    setIsSyncing(true);
    const { data, error } = await supabase
      .from('queues')
      .insert([{ airport_iata: selectedAirport.iata, start_time: new Date().toISOString() }])
      .select();

    if (!error && data.length > 0) {
      setActiveQueueId(data[0].id);
      localStorage.setItem("activeQueue", JSON.stringify({ id: data[0].id, airport: selectedAirport }));
    }
    setIsSyncing(false);
  };

  const handleEndQueue = async () => {
    if (!activeQueueId) return;
    setIsSyncing(true);
    await supabase.from('queues').update({ end_time: new Date().toISOString() }).eq('id', activeQueueId);
    localStorage.removeItem("activeQueue");
    setActiveQueueId(null);
    fetchAverageTime(selectedAirport.iata);
    setIsSyncing(false);
  };

  // --- 6. FILTRO RICERCA ---
  const filteredAirports = (airportsData || []).filter(a => {
    const s = search.toLowerCase();
    if (s.length === 3) return a.iata?.toLowerCase() === s;
    return a.name?.toLowerCase().includes(s) || a.iata?.toLowerCase().includes(s);
  }).slice(0, 5);

  return (
    <div style={{ height: "100vh", width: "100vw", position: "relative", fontFamily: "sans-serif", overflow: "hidden" }}>
      
      <header style={{ 
        position: "absolute", top: 0, left: 0, right: 0, zIndex: 1100, 
        background: "rgba(255, 255, 255, 0.9)", backdropFilter: "blur(5px)",
        padding: "15px 20px", borderBottom: "1px solid #ddd", textAlign: "center"
      }}>
        <h1 style={{ margin: "0", fontSize: "22px", color: "#2c3e50" }}>✈️ Airport Queue Tracker</h1>
        <p style={{ margin: 0, fontSize: "13px", color: "#5a67d8" }}>Tempi d'attesa security in tempo reale</p>
      </header>
  
      <div style={{ position: "absolute", top: "100px", left: "50%", transform: "translateX(-50%)", zIndex: 1000, width: "320px" }}>
        <div style={{ background: "white", padding: "10px", borderRadius: "8px", boxShadow: "0 4px 12px rgba(0,0,0,0.15)" }}>
          <input
            style={{ width: "100%", padding: "10px", boxSizing: "border-box", borderRadius: "4px", border: "1px solid #ccc" }}
            placeholder="Cerca aeroporto (es. MXP)..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && filteredAirports.map(a => (
            <div key={a.iata} onClick={() => { setSelectedAirport(a); setSearch(""); }} style={{ padding: "10px", cursor: "pointer", borderTop: "1px solid #eee" }}>
              <strong>{a.name}</strong> ({a.iata})
            </div>
          ))}
        </div>
      </div>

      {activeQueueId && (
        <div style={{ position: "absolute", bottom: "30px", left: "50%", transform: "translateX(-50%)", zIndex: 2000, background: "#f1c40f", padding: "20px", borderRadius: "15px", textAlign: "center", width: "250px", boxShadow: "0 4px 15px rgba(0,0,0,0.2)" }}>
          <strong>⏱️ Sei in coda...</strong>
          <button onClick={handleEndQueue} disabled={isSyncing} style={{ marginTop: "10px", padding: "10px", background: "black", color: "white", border: "none", borderRadius: "5px", cursor: "pointer", width: "100%" }}>
            HO FINITO
          </button>
        </div>
      )}

      {/* LEGENDA COLORI */}
      <div style={{ position: "absolute", bottom: "20px", right: "20px", zIndex: 1000, background: "white", padding: "10px", borderRadius: "8px", boxShadow: "0 2px 10px rgba(0,0,0,0.1)", fontSize: "11px" }}>
        <div style={{ marginBottom: "3px" }}><span style={{ color: "#2ecc71" }}>●</span> &lt;15 min</div>
        <div style={{ marginBottom: "3px" }}><span style={{ color: "#f39c12" }}>●</span> 15-30 min</div>
        <div><span style={{ color: "#e74c3c" }}>●</span> &gt;30 min</div>
      </div>

      <MapContainer center={[45, 10]} zoom={5} style={{ height: "100%", width: "100%" }}>
        <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        
        {selectedAirport && <FlyToAirport coords={[parseFloat(selectedAirport.lat), parseFloat(selectedAirport.lon)]} />}

        {([...nearbyAirports, ...(selectedAirport ? [selectedAirport] : [])]).map((airport, index) => {
          const isSelected = selectedAirport?.iata === airport.iata;
          return (
            <Marker 
              key={`${airport.iata}-${index}`} 
              position={[parseFloat(airport.lat), parseFloat(airport.lon)]}
              icon={getIcon(isSelected ? averageTime : null)}
              eventHandlers={{ click: () => setSelectedAirport(airport) }}
            >
              <Popup>
                <div style={{ textAlign: 'center' }}>
                  <h3 style={{ margin: 0 }}>{airport.name}</h3>
                  {isSelected ? (
                    <>
                      <div style={{ fontSize: "20px", fontWeight: "bold", margin: "10px 0" }}>{averageTime} {typeof averageTime === 'number' ? 'min' : ''}</div>
                      {!activeQueueId && <button onClick={handleStartQueue} style={{ background: '#2ecc71', color: 'white', border: 'none', padding: '10px', borderRadius: '5px', cursor: 'pointer' }}>Inizia Coda</button>}
                    </>
                  ) : <p>Clicca per i tempi</p>}
                </div>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>
    </div>
  );
}

export default App;