#!/usr/bin/env bash
# Platino / client_id 75 — servicios oct–nov 2026. Folios 2611021209 …
# Uso: API="https://recorriendokilometros.com.mx/api" bash scripts/import-platino-oct-nov-2026.sh

set -euo pipefail
API="${API:-https://recorriendokilometros.com.mx/api}"

platino_post() {
  local body="$1"
  curl -s -X POST "$API/contracts" -H 'Content-Type: application/json' -d "$body"
  echo
}

# vehicle Starex default (mismo JSON base)
STAREX_NOTES='{"mode":"servicio","contactName":"Platino","contactPhone":"+52 1 33 1356 4728","referencias":"","unitType":"Mini Van","departureTime":"","returnTime":"","serviceTime":"SERVICE_TIME","calendarEventMode":"dual","vehicle":{"id":5,"vehicle_code":"STAREX-2019","license_plate":"98-RE-7E"},"uiNotes":""}'

suburban_notes() {
  echo "$STAREX_NOTES" | sed 's/"Mini Van"/"Suburban"/'
}

crafter_notes() {
  echo '{"mode":"servicio","contactName":"Platino","contactPhone":"+52 1 33 1356 4728","referencias":"","unitType":"Van Sprinter / Crafter","departureTime":"","returnTime":"","serviceTime":"SERVICE_TIME","calendarEventMode":"dual","vehicle":{"id":3,"vehicle_code":"CRAFTER-2024","license_plate":"35-RD-7Z"},"uiNotes":""}'
}

mk() {
  local folio="$1" start="$2" end="$3" origin="$4" dest="$5" itinerary="$6" time="$7" status="$8" notes_tpl="$9"
  local notes
  notes=$(echo "$notes_tpl" | sed "s/SERVICE_TIME/$time/")
  jq -n \
    --arg cn "$folio" \
    --arg sd "$start" \
    --arg ed "$end" \
    --arg o "$origin" \
    --arg d "$dest" \
    --arg it "$itinerary" \
    --arg st "$status" \
    --arg notes "$notes" \
    '{
      contract_number: $cn,
      quote_id: null,
      client_id: 75,
      start_date: $sd,
      end_date: $ed,
      origin: $o,
      origin_maps: null,
      destination: $d,
      destination_maps: null,
      itinerary: $it,
      passenger_count: null,
      total_amount: 1100,
      status: $st,
      num_units: 1,
      event_type: "Servicio",
      vehicle_name: "98-RE-7E",
      purchase_order_ref: "OC-2NOV26",
      invoice_ref: "",
      notes: $notes
    }'
}

# --- 2611021209 … 2611021234 ---
platino_post "$(mk 2611021209 2026-10-06 2026-10-06 "Almacén Parque Industrial Nogales" "Regreso empleados" "Chofer: Poncho. 3:00 pm recoger a todos en Almacén Parque Industrial Nogales (regreso)." "15:00" "Por cobrar" "$STAREX_NOTES")"
platino_post "$(mk 2611021210 2026-10-07 2026-10-07 "Almacén 1 (Technology)" "Almacén 2 CUCBA" "Chofer: Rosco. 3:00 pm almacén 1 (enfrente de Technology) / 5:00 pm almacén 2 (CUCBA)." "15:00" "Por cobrar" "$STAREX_NOTES")"
platino_post "$(mk 2611021211 2026-10-08 2026-10-08 "Almacén 1" "Almacén 2" "Chofer: (no confirmado). 3:00 pm almacén 1 / 5:00 pm almacén 2." "15:00" "Por cobrar" "$STAREX_NOTES")"
platino_post "$(mk 2611021212 2026-10-12 2026-10-12 "Midtown / Hyatt" "Arrow Parque Industrial Pinar" "Chofer: Poncho, Rosco, Christian, César. 8:00 am Midtown→Arrow (Winona, Wendy, Michael, Barbara S., Cody); 8:00 am Hyatt→Arrow (Daisy, Barbara C., Brianna, Monika); 4:30 pm Arrow→Midtown; 4:30 pm Arrow→Hyatt; 5:30 pm Winona & Wendy: Midtown→Vaca Argentina Andares, regreso ~8:30 pm." "08:00" "Por cobrar" "$STAREX_NOTES")"
platino_post "$(mk 2611021213 2026-10-13 2026-10-13 "Midtown / Hyatt" "Arrow / Aeropuerto" "Chofer: Poncho, Rosco, Christian, César; Rosco (Dennis). 8:00 am Midtown→Arrow; 8:00 am Hyatt→Arrow; 4:30 pm Arrow→Midtown; 4:30 pm Arrow→Hyatt; Dennis De Franco: Arrow→Aeropuerto, cambia a 8:00 pm Midtown→Aeropuerto." "08:00" "Por cobrar" "$STAREX_NOTES")"
platino_post "$(mk 2611021214 2026-10-14 2026-10-14 "Midtown / Hyatt" "Arrow / Almacén 2" "Chofer: Poncho, Rosco, Christian, César. 8:00 am Midtown→Arrow; 8:00 am Hyatt→Arrow; 4:30 pm Arrow→Midtown; grupo Hyatt sin regreso; 9:00 am camioneta 20 pax: Arrow→Almacén 2 (Av. Cucba 175, Zapopan), espera 11–12 pm." "08:00" "Por cobrar" "$STAREX_NOTES")"
platino_post "$(mk 2611021215 2026-10-15 2026-10-15 "Midtown / Hyatt" "Arrow / Tlaquepaque" "Chofer: Poncho, Rosco, Christian, César. 8:00 am Midtown→Arrow; 8:00 am Hyatt→Arrow; 4:30 pm Arrow→Midtown; 4:30 pm Arrow→Hyatt; ~2:00 pm / 7 pm: ambos grupos Arrow→Tlaquepaque, cena, regreso Midtown y Hyatt." "08:00" "Por cobrar" "$STAREX_NOTES")"
platino_post "$(mk 2611021216 2026-10-16 2026-10-16 "Hyatt / Midtown" "Aeropuerto GDL" "Chofer: Poncho, Rosco. 8:30 am Hyatt→Aeropuerto (Daisy, Brianna, Barbara C., Monika); 8:40 am Midtown→Aeropuerto (Winona, Michael); 10:00 am Midtown→Aeropuerto (Barbara S., Wendy, Cody)." "08:30" "Por cobrar" "$STAREX_NOTES")"
platino_post "$(mk 2611021217 2026-10-19 2026-10-19 "Aeropuerto GDL" "Hotel Riu" "Chofer: Rosco. 9:35 pm Mike Fassula, Jeff Lassek, Michael Weiner, Steve Duty – UA 5260: Aeropuerto→Riu (vuelo retrasado 11:25 pm)." "21:35" "Por cobrar" "$STAREX_NOTES")"
platino_post "$(mk 2611021218 2026-10-20 2026-10-20 "Riu / Hilton Midtown" "Arrow Parque Industrial Pinar" "Chofer: Rosco. 7:45 am Riu→Arrow; 4:45 pm Arrow→Riu (Mike Fassula y equipo); 7:00 am Hilton Midtown→Arrow; 5:00 pm regreso." "07:45" "Por cobrar" "$STAREX_NOTES")"
platino_post "$(mk 2611021219 2026-10-21 2026-10-21 "Riu / Hilton Midtown" "Arrow Parque Industrial Pinar" "Chofer: Rosco. 7:45 am Riu→Arrow (solo ida); 7:00 am Hilton Midtown→Arrow; 5:00 pm regreso." "07:45" "Por cobrar" "$STAREX_NOTES")"
platino_post "$(mk 2611021220 2026-10-22 2026-10-22 "Riu / Central Módulo 2 ETN" "Aeropuerto / Hyatt" "Chofer: Rosco; Iván Ordaz (Sentra apoyo externo \$400). 3:00 am Riu→Aeropuerto (Mike Fassula y equipo); 7:15 pm Armin Scholl: Central Módulo 2 ETN→Hyatt." "03:00" "Por cobrar" "$STAREX_NOTES")"
platino_post "$(mk 2611021221 2026-10-26 2026-10-26 "Aeropuerto GDL" "Arrow / Midtown" "Chofer: Rosco. 11:35 am Nicole Speake y Heather Robins – UA 2346: Aeropuerto→Arrow; 5:00 pm Arrow→Midtown." "11:35" "Por cobrar" "$STAREX_NOTES")"
platino_post "$(mk 2611021222 2026-10-27 2026-10-27 "Midtown" "Arrow" "Chofer: Rosco. 7:00 am Midtown→Arrow; 5:00 pm Arrow→Midtown (CANCELADO)." "07:00" "Cancelado" "$STAREX_NOTES")"
CRAFT_NOTES=$(crafter_notes | sed 's/SERVICE_TIME/07:00/')
platino_post "$(jq -n --arg cn 2611021223 --arg sd 2026-10-28 --arg ed 2026-10-28 --arg o "Midtown" --arg d "Arrow / Aeropuerto" --arg it "Chofer: Alex (Crafter). 7:00 am Midtown→Arrow; 12:00 pm Arrow→Aeropuerto." --arg notes "$CRAFT_NOTES" '{contract_number:$cn,quote_id:null,client_id:75,start_date:$sd,end_date:$ed,origin:$o,origin_maps:null,destination:$d,destination_maps:null,itinerary:$it,passenger_count:null,total_amount:1100,status:"Por cobrar",num_units:1,event_type:"Servicio",vehicle_name:"35-RD-7Z",purchase_order_ref:"OC-2NOV26",invoice_ref:"",notes:$notes}')"
platino_post "$(mk 2611021224 2026-10-04 2026-10-04 "Aeropuerto GDL" "Midtown / Hilton" "Chofer: Rosco/Juan. 11:25 am Sarah Grider, John Maguire, Sara Rose (UA 2346); 1:35 pm Ben Brandse, Mesly Casado, Greg Mills (UA 5235): Aeropuerto→Midtown/Hilton." "11:25" "Por cobrar" "$STAREX_NOTES")"
platino_post "$(mk 2611021225 2026-10-10 2026-10-10 "Aeropuerto GDL" "Hilton Midtown" "Chofer: Poncho, Rosco. 10:40 am Michael Catchpole (AA 2598): Aeropuerto→Midtown; 12:40 pm Cody Wozniczka (AA 6490): Aeropuerto→Hilton Midtown." "10:40" "Por cobrar" "$STAREX_NOTES")"
platino_post "$(mk 2611021226 2026-10-11 2026-10-11 "Aeropuerto GDL" "Midtown / Hyatt" "Chofer: Poncho, Rosco, Betty/EMT (van). 11:30 am Barbara Strozier/Wendy Carney (DL 1992)→Midtown; 1:35 pm grupo 3 vuelos→Hyatt; 1:55 pm Winona Johnson/Dennis De Franco (AA 3271)→Midtown." "11:30" "Por cobrar" "$STAREX_NOTES")"
platino_post "$(mk 2611021227 2026-10-25 2026-10-25 "Aeropuerto GDL" "Hyatt" "Chofer: Rosco no fue (olvido) → Poncho manda carro de apoyo. 11:30 am Alan Simmons y Gerri Laufer (DL 1992): Aeropuerto→Hyatt." "11:30" "Por cobrar" "$STAREX_NOTES")"
platino_post "$(mk 2611021228 2026-10-30 2026-10-30 "Aeropuerto GDL" "Hyatt Andares" "Chofer: Iván Ordaz (Sentra apoyo externo). 4:25 pm Julie Brower (Volaris Y4 1761): Aeropuerto→Hyatt Andares." "16:25" "Por cobrar" "$STAREX_NOTES")"
platino_post "$(mk 2611021229 2026-11-01 2026-11-01 "Aeropuerto GDL" "Hyatt Andares" "Chofer: Iván Ordaz. 5:28/5:30 pm Paula Metcaffe (Volaris Y4 1761): Aeropuerto→Hyatt Andares (vuelo retrasado 6:50 pm)." "17:30" "Por cobrar" "$STAREX_NOTES")"
platino_post "$(mk 2611021230 2026-11-02 2026-11-02 "Hyatt" "Arrow" "Chofer: Por asignar. 8:00 am Julie Brower: Hyatt→Arrow; 4:00 pm Arrow→Hyatt." "08:00" "Por cobrar" "$STAREX_NOTES")"
SUB_NOTES=$(suburban_notes | sed 's/SERVICE_TIME/08:00/')
platino_post "$(jq -n --arg cn 2611021231 --arg sd 2026-11-03 --arg ed 2026-11-03 --arg o "Hyatt / Grand Fiesta Americana" --arg d "Arrow / Sanmina P1" --arg it "Chofer: Por asignar. 8:00 am Julie Brower: Hyatt→Arrow; 4:00 pm Arrow→Hyatt; 7:15 am Stephanie Bellantuono, Lynn Lloyd, Lauren Gee: Grand Fiesta→Sanmina P1 (Suburban)." --arg notes "$SUB_NOTES" '{contract_number:$cn,quote_id:null,client_id:75,start_date:$sd,end_date:$ed,origin:$o,origin_maps:null,destination:$d,destination_maps:null,itinerary:$it,passenger_count:null,total_amount:1100,status:"Por cobrar",num_units:1,event_type:"Servicio",vehicle_name:"98-RE-7E",purchase_order_ref:"OC-2NOV26",invoice_ref:"",notes:$notes}')"
SUB_NOTES2=$(suburban_notes | sed 's/SERVICE_TIME/06:00/')
platino_post "$(jq -n --arg cn 2611021232 --arg sd 2026-11-04 --arg ed 2026-11-04 --arg o "Hyatt / Grand Fiesta Americana" --arg d "Aeropuerto / Arrow" --arg it "Chofer: Por asignar. 6:00 am Julie Brower: Hyatt→Aeropuerto; 8:00 am Stephanie Bellantuono, Lynn Lloyd, Lauren Gee: Grand Fiesta→Arrow (Suburban)." --arg notes "$SUB_NOTES2" '{contract_number:$cn,quote_id:null,client_id:75,start_date:$sd,end_date:$ed,origin:$o,origin_maps:null,destination:$d,destination_maps:null,itinerary:$it,passenger_count:null,total_amount:1100,status:"Por cobrar",num_units:1,event_type:"Servicio",vehicle_name:"98-RE-7E",purchase_order_ref:"OC-2NOV26",invoice_ref:"",notes:$notes}')"
platino_post "$(mk 2611021233 2026-11-05 2026-11-05 "Atlas Country Club" "Hyatt" "Chofer: Por asignar. 9:00 am Paula Metcaffe: Atlas Country Club→Hyatt." "09:00" "Por cobrar" "$STAREX_NOTES")"
SUB_NOTES3=$(suburban_notes | sed 's/SERVICE_TIME/06:00/')
platino_post "$(jq -n --arg cn 2611021234 --arg sd 2026-11-06 --arg ed 2026-11-06 --arg o "Hyatt / Grand Fiesta Americana" --arg d "Aeropuerto GDL" --arg it "Chofer: Por asignar (Suburban). 6:00 am Paula Metcaffe: Hyatt→Aeropuerto; 6:00 am Lauren Gee, Dave Leggo, Karolina Hanham: Grand Fiesta→Aeropuerto (Suburban)." --arg notes "$SUB_NOTES3" '{contract_number:$cn,quote_id:null,client_id:75,start_date:$sd,end_date:$ed,origin:$o,origin_maps:null,destination:$d,destination_maps:null,itinerary:$it,passenger_count:null,total_amount:1100,status:"Por cobrar",num_units:1,event_type:"Servicio",vehicle_name:"98-RE-7E",purchase_order_ref:"OC-2NOV26",invoice_ref:"",notes:$notes}')"

echo "Listo. Folios 2611021209–2611021234."
