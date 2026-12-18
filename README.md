# AccuPower Lab PWA (v9 — Datasikkerhed & 1200 Hz-klar performance)

## Nyheder i v9
### Datasikkerhed
- **Bekræftelse ved "Ryd historik"**: Kræver `confirm()` før sletning af gemte forsøg.
- **Synlig fejlbesked ved IndexedDB-fejl**: Advarer direkte i statuslinjen (`IKKE GEMT`), så du straks kan eksportere JSON/CSV.
- **Persistent storage (`navigator.storage.persist()`)**: Beskytter IndexedDB mod browserens automatiske oprydning.
- **USB-afbrydelse & capture-watchdog**: Hvis USB-stikket rykkes ud eller datastrømmen fryser i 1,5 sek. under optagelse, reddes opsamlede data i stedet for at appen hænger i `OPTAGER`.
- **Værts-tjek ved "Send til hoved-app"**: Giver klar besked hvis intet overordnet vindue er åbent (og understøtter `ACCUPOWER_TRIAL_ACK`).
- **Stabil `localStorage`-nøgle (`accupower_lab_prefs`)**: Migrerer automatisk fra tidligere versioner, så brugerdefinerede `.acl`-filer bevares fremover.

### Performance (200 Hz → 1200 Hz)
- **DOM-throttling (~16 Hz)**: `sample`-eventet rører ikke længere DOM'en på hvert sample.
- **Batch-trimming af `ringBuffer`**: Erstatter $O(n)$ `shift()` på hvert sample med effektiv batch-trimming.
- **Smart canvas-gentegning + stride-decimering**: Tegner kun når der er nye data eller ændringer i analysevisning, og decimerer automatisk ved høje samplingsfrekvenser.
- **Opdelt IndexedDB v2 (`trials` + `trial_samples`)**: Indlæser kun lette metadata ved opstart og lazy-loader rå kurvedata ved klik på Analyse/Eksport.
