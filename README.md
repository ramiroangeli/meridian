# Meridian

Mi sistema de finanzas personales: todas mis cuentas, de distintos países y monedas, en un solo lugar. Lo estoy construyendo yo, [Ramiro](https://github.com/ramiroangeli).

![Pantalla de inicio de Meridian, con el total en tres monedas y el reparto por cuenta](docs/img/inicio.jpg)

## Qué hace

- **Un solo total.** Reúne bancos, brókers, billeteras y cripto, y muestra el patrimonio en dólares australianos, dólares estadounidenses y euros.
- **Mes a mes.** Guarda la historia de cada cuenta y avisa cuando un saldo quedó viejo.
- **Gastos claros.** Muestra en qué se va el dinero, por categoría y en el período que elija.
- **Un equipo de agentes de IA.** Leen los datos, preparan el cierre del mes y dejan propuestas. La decisión siempre es mía.

| Cuentas | Gastos |
| --- | --- |
| ![Cuentas agrupadas por entidad](docs/img/cuentas.jpg) | ![Gastos por mes y por categoría](docs/img/gastos.jpg) |

Los agentes trabajan en una oficina 3D, donde se ve en qué está cada uno:

![Oficina 3D con las áreas del equipo de agentes](docs/img/agentes.jpg)

## Cómo está hecho

Next.js, TypeScript y PostgreSQL, publicado en Vercel. Los agentes son de Claude y se conectan por MCP (Model Context Protocol).

Los saldos llegan por conexión de solo lectura donde la entidad lo permite. El resto se actualiza una vez por mes.

## Estado

En desarrollo. **Todas las cifras de las capturas son inventadas**, y el repositorio no contiene datos reales ni claves: viven en la base de datos y en las variables del servidor.

## Guía técnica

### Cómo funciona

- **Este sistema** guarda los datos, aplica los permisos, registra cada acción y muestra el tablero y la sala 3D.
- **Tu Claude** es el motor de los agentes. Se conecta por MCP, lee datos, registra ejecuciones y deja propuestas.
- **Vos** aprobás, rechazás o posponés desde el tablero. El conector no puede aprobar, pausar ni cambiar permisos.

No hay llamadas a una API de modelo: el costo de IA es la suscripción de Claude de cada usuario. Las respuestas del chat despiertan una tarea de ese mismo Claude.

### Probarlo en tu computadora

```bash
npm install
npm run build && npm start        # http://localhost:3000
npm test                          # 18 comprobaciones de punta a punta, con el servidor en marcha
```

Sin `DATABASE_URL` usa una base Postgres embebida en `.data/` y carga datos de ejemplo. En local, el tablero queda abierto y el token del conector es `dev-token`.

### Desplegar en Vercel

1. Subí el repo a GitHub e importalo en Vercel.
2. Agregá una base Postgres (Supabase o Neon). Definí `DATABASE_URL` con la cadena de conexión del pooler; con la integración de Vercel alcanza `POSTGRES_URL`.
3. Definí `APP_PASSWORD`, `SESSION_SECRET` y `MCP_TOKEN` (ver `.env.example`). Usá valores largos y aleatorios.
4. En el primer pedido se crean las tablas y los datos de ejemplo.

### Conectar Claude

Agregá un conector personalizado con la dirección `https://TU-DOMINIO/api/k/TU_MCP_TOKEN/mcp` y pedile: "revisá el estado del sistema en Meridiano".

| Herramienta | Qué hace |
| --- | --- |
| `get_system_status` | Pausa, reglas de operación, antigüedad de cada dato |
| `get_overview`, `list_accounts`, `list_transactions` | Lectura de patrimonio, cuentas y movimientos |
| `create_account`, `record_balance`, `import_transactions` | Crea cuentas, registra saldos (los convierte a AUD) y movimientos; descarta duplicados |
| `list_agents`, `start_agent_run`, `finish_agent_run` | Ficha de cada agente y registro de sus ejecuciones |
| `get_alerts` | Lo único por lo que Alma le escribe al usuario, sin repetir lo ya avisado |
| `get_monthly_close` | Cierre del mes para Bruno: gastos contra el promedio, lo raro y las diferencias de saldos |
| `get_chat_inbox`, `finish_chat` | Solo en el conector del chat. Los mensajes del chat sin responder, con lo necesario para contestarlos, y el cierre |
| `send_message`, `log_conversation` | Mensajes de un agente al usuario o a un colega, y registro de una charla en Claude |
| `create_proposal`, `list_proposals`, `list_events` | Propuestas para tu decisión e historial |

### Estructura

```
lib/schema.ts      tablas (todas con user_id, listas para varios usuarios)
lib/seed.ts        datos de ejemplo
lib/state.ts       arma el estado que consume el tablero
lib/mcp-tools.ts   herramientas del conector
lib/auth.ts        sesión del tablero y token del conector
app/api/           estado, ingreso, pausa, propuestas, conector MCP
public/tablero.html  tablero
public/chat.js       chat de Agentes
public/oficina.js    oficina 3D: nueve salas por área, personas animadas según su estado
lib/org.ts         organigrama: persona, puesto, área y modelo sugerido de cada agente
public/estilo.css    colores, vidrio, fondo y movimiento de todas las pantallas
public/estilo.js     ventana de Apariencia y animaciones compartidas
scripts/e2e.mjs    prueba de punta a punta
```

### Límites conocidos de esta versión

- El token en la URL sirve para un solo usuario. Antes de sumar terceros hay que pasar a OAuth.
- Los límites de la política de inversión, el calendario fiscal y los costos son valores de ejemplo.
- El tablero solo importa CSV de Money Lover. Los movimientos de los bancos entran por el conector.

### Cómo se coordinan los agentes

Los chats de Claude no se hablan entre sí. Se coordinan a través de Meridiano, como un equipo que trabaja con tickets:

1. Un chat o una tarea programada "se pone el uniforme" de un agente con `get_agent_brief`: recibe sus instrucciones, el protocolo de trabajo y su bandeja.
2. Trabaja, y si necesita a otra área deja una tarea con `assign_task`. Si algo requiere dinero o una decisión, deja una propuesta para el usuario.
3. El agente destinatario encuentra la tarea en su bandeja la próxima vez que corre y la mueve con `update_task` (en curso, hecha o bloqueada).
4. El usuario ve todo en Agentes (Equipo, Chat, Oficina 3D y Tareas), puede asignar o cancelar tareas, y es el único que aprueba propuestas.

Límites contra bucles: 40 tareas entre agentes por día, 12 abiertas por agente, sin duplicados ni autoasignación, y nada se mueve con el sistema en pausa.

### Compras puntuales en Kraken

- Para comprar y mantener, aparte del trading de Teo. Un agente la arma con `propose_purchase` y no sale ninguna orden hasta que el usuario la aprueba en Decisiones.
- Solo compra al contado BTC, ETH, XRP o HYPE, con un máximo por aprobación (`SPOT`, en `lib/spot-calc.ts`). Usa órdenes límite que esperan en el libro. Si la moneda cotiza en USD, antes cambia los AUD de esa compra.
- `advance_purchase` consulta Kraken y mueve lo que quedó atrás, hasta 1% del primer precio. La vigilancia diaria hace lo mismo como respaldo.
- Una orden sin respuesta se busca en Kraken por su identificador antes de mandar otra, para no comprar dos veces.
- "Pausar agentes" no la frena, porque la aprobó el usuario. Se corta con "Cancelar lo que falta".

### Chat de Agentes

- Agentes → Chat muestra lo que el usuario habla con cada agente, lo que los agentes se dicen entre sí y lo que le reportan a Alma. `lib/chat.ts` lo arma con filas que ya existen (tareas, cierres de turno, propuestas) y con `agent_messages`.
- El usuario puede escribirle a un agente. Con las respuestas automáticas configuradas, la app avisa a su Claude y el agente contesta solo. Sin ellas, lo recibe con `get_agent_brief` y contesta la próxima vez que trabaja desde Claude.
- Una charla en Claude aparece solo si el agente la registra con `log_conversation`. Lo que se habló antes de que existiera esa herramienta no está.
- Se rechazan mensajes con números de cuenta, tarjeta o IBAN. Un mensaje no aprueba propuestas ni cambia permisos. Límite: 60 mensajes de agentes por día.

### Respuestas automáticas

Cuando el usuario escribe en el chat, la app dispara una [tarea programada de Claude](https://code.claude.com/docs/en/routines) por su API. Usa el plan de Claude del usuario, no la API paga.

- **Recorrido:** la app espera 20 segundos para juntar mensajes seguidos y manda un aviso sin el texto. Claude lee los mensajes con `get_chat_inbox`, contesta con `send_message` y cierra con `finish_chat`, que le devuelve lo que haya entrado mientras tanto.
- **Consumo:** un solo aviso activo a la vez, hasta 30 por día (`WAKE_LIMIT_DAY`, en `lib/wake.ts`), sin reintentos automáticos de un aviso fallido. Un mensaje que nunca se avisó, por ejemplo porque faltaba configurar, sale solo al abrir el chat.
- **Quién puede disparar:** solo el tablero, con sesión iniciada. El conector no puede.
- **Conector propio:** la tarea usa una dirección aparte, con clave derivada de `MCP_TOKEN`, que solo expone `CHAT_TOOLS` (en `lib/mcp-tools.ts`): leer, proponer y contestar. Una herramienta nueva, como las de operar, no aparece ahí aunque haya un mandato activo. `get_chat_inbox` y `finish_chat` existen solo en ese conector, así que una tarea armada con el completo no puede contestar. Además, mientras hay una respuesta en curso el servidor rechaza comprar, vender y mover stops desde cualquier conector.
- **Puestos sin activar:** contestan consultas con sus instrucciones, sin quedar activados.
- **Estados en el chat:** enviado, avisado, trabajando, respondido o fallido con el motivo y "Reintentar". Un aviso sin novedades por 10 minutos, o 15 si ya había empezado, figura como fallido. "Copiar pedido" sigue disponible.

Configuración:

1. En Agentes → Chat, con un agente elegido, abrir "Configurar las respuestas automáticas" y copiar la dirección del conector. Agregarla en Claude como conector personalizado, con el nombre "Meridian chat".
2. En [claude.ai/code/routines](https://claude.ai/code/routines), crear una tarea con las instrucciones que se copian del mismo lugar, disparador **API**, este repositorio y **solo** el conector "Meridian chat". Quitar los demás: vienen incluidos.
3. En Vercel, cargar `CLAUDE_ROUTINE_URL` (la dirección que termina en `/fire`) y `CLAUDE_ROUTINE_TOKEN` (la clave, que se muestra una sola vez), y volver a desplegar. Acepta el valor con comillas, con "Bearer" o el ejemplo completo. Si algo no sirve, el chat dice qué variable es, sin mostrar su contenido.

Las tareas con disparador API están en versión preliminar y pueden cambiar. Prueba con un Claude simulado: `WAKE_PORT` en `scripts/e2e.mjs`.

### Cierre mensual y avisos

- Bruno hace el cierre el día 1, con las capturas y el CSV que pasa el usuario. `get_monthly_close` trae los números y él deja un resumen en el chat.
- Alma revisa una vez por semana con `get_alerts` y escribe solo por tres motivos: un gasto fuera de lo normal, la actualización del mes sin hacer desde el día 8, o una propuesta que espera decisión.
- Un gasto es raro si llega a AUD 200, supera 2,5 veces lo habitual de su categoría y es el mayor de los últimos seis meses. En una categoría casi sin historia, desde AUD 300. También avisa si una categoría duplica su promedio y lo pasa por AUD 200. Los límites están en `LIMITS`, en `lib/review-calc.ts`.
- Lo avisado queda en `agent_notices` y no se repite. Un saldo a mano de hace días no genera avisos.
- Las instrucciones de Alma y Bruno se actualizan solas desde `lib/org.ts`.

### Subsecciones

En `public/tablero.html`, `SUBS` agrupa varias pantallas bajo una entrada del menú. Para sumar una: agregarla a la lista, definir `V.id` y enlazarla con `#id`. Las pestañas se dibujan solas.

### Kraken y vigilancia

- `lib/kraken.ts`: cliente de solo lectura (saldos y órdenes abiertas). No tiene funciones para operar ni retirar.
- `lib/rules.ts`: reglas sin IA. Caída de más de 15% en 7 días despierta a Freya; suba de más de 25%, a Elio; una orden abierta hace más de 7 días, a Gael; reserva fiscal corta, a Inés. Si ese agente todavía no trabaja, la alerta le llega a Alma.
- `lib/watch.ts`: sincroniza, guarda la foto mensual del patrimonio, corre las reglas y deja tareas (máximo 10 por día, sin duplicados).
- `vercel.json`: corre la vigilancia todos los días a las 20:00 UTC. También se puede correr desde Sistema o con la herramienta `refresh_data`.

Variables nuevas en Vercel: `KRAKEN_API_KEY`, `KRAKEN_API_SECRET` (clave exclusiva para Meridiano, solo con permisos de consulta) y `CRON_SECRET`.

Pruebas: `npm run test:unit` (firma de Kraken contra el ejemplo oficial y reglas) y `npm test` con el servidor en marcha. Con `E2E_RESET=1` y un Kraken simulado se prueba también el paso a datos reales.

### Cuentas cargadas a mano

- En Cuentas se agregan bancos, brókers y billeteras, con o sin saldo, y se actualiza el saldo de cada una con su fecha. Las de Kraken se cargan solas y no se editan.
- La conversión a AUD usa AUD/USD y EUR/USD de Kraken y, para el peso, el dólar oficial de la API pública del BCRA. Para otra moneda hay que indicar el equivalente. El historial conserva la conversión del día en que se cargó cada saldo; el total de hoy usa el último cambio.
- Los nombres con números largos se rechazan, para no guardar números de cuenta ni de tarjeta. Una cuenta con movimientos importados no se puede borrar.
- Un auto u otro bien se carga con la clase "Otros bienes" y su valor estimado: suma al patrimonio y no genera avisos por antigüedad.
- Conexiones muestra qué opción de lectura ofrece cada entidad, con su fuente.

### Impuestos y gastos fijos

- **Impuestos** es un registro por año fiscal australiano, con un 15% fijo (`TAX_RATE`, en `lib/tax-calc.ts`). Lo facturado se lee de los ingresos importados de Money Lover cuya categoría empieza con "Consultoría" (`BILLED`); lo separado se anota en la pantalla o con `record_tax_entry`. No estima el impuesto real, no avisa si falta y no cambia saldos ni la caja.
- Un importe facturado se puede corregir en la pantalla o con `correct_billed`. La corrección va en `tax_edits`, atada al movimiento, y se conserva al volver a importar. Si después se edita ese movimiento en Money Lover, para la importación es otro y vale lo nuevo.
- **Gastos fijos**, en Caja, salen solos de los movimientos: misma nota (o misma categoría y monto), frecuencia semanal, quincenal o mensual y monto parecido. Reconoce "cuota 3/12" y deja de esperarla al terminar. Si uno deja de aparecer en lo cargado, pasa a "Ya no se pagan". Se puede descartar uno detectado o agregar otro a mano.
- La previsión de Caja resta solo los fijos que se conocen: no supone ingresos ni otros gastos.
- Reglas en `lib/fixed-calc.ts`; pruebas en `scripts/fijos-test.mjs`.

### Gastos de Money Lover

- En Caja se sube la exportación CSV de Money Lover. Se importa al elegir el archivo. Solo pide confirmar si va a quitar movimientos ya importados.
- Cada cartera queda como un registro de movimientos sin saldo: alimenta ingresos y gastos, pero no el patrimonio.
- Se puede volver a subir: reconoce los movimientos por su contenido y quita los que ya no están en el período del archivo.
- Los traspasos y la compra o venta de vehículos no cuentan como ingreso ni gasto. Las devoluciones de compras descuentan gasto. Las reglas están en `lib/moneylover-parse.ts`.
- Si también se importan los movimientos del banco donde se pagan esos gastos, se contarían dos veces.

### Estilo

- Tarjetas de vidrio sobre un fondo de color difuso. En Apariencia, arriba a la derecha, se eligen tema, color del fondo (siete combinaciones o uno propio) e intensidad. Queda guardado en ese navegador.
- El color elegido se lleva siempre a la misma luminosidad, para que el texto se lea con cualquiera.
- Solo la barra superior, el menú del teléfono y las ventanas desenfocan lo que tienen detrás. Las tarjetas son translúcidas, sin filtro, para no frenar el desplazamiento.
- Respeta las preferencias del sistema de menos movimiento, menos transparencia y más contraste.
- Para una pantalla nueva alcanza con las clases `panel` o `glass`, `tabs` o `subnav`, y un botón con `id` y `aria-expanded` para lo que se abre.

### Inicio

- Es la primera pantalla: total en AUD, USD y EUR, por tipo de activo y por lugar, valor de cada cuenta mes a mes, gastos, pendientes, cripto y tus ETF. `get_dashboard` da lo mismo por el conector.
- La moneda se elige arriba a la derecha y queda recordada en ese navegador. Todo se convierte al último cambio leído, también los meses anteriores: así la moneda elegida no cambia la comparación entre meses.
- Los saldos en otra moneda se valúan en AUD al último cambio, también los pesos (dólar oficial). La cripto cargada a mano, a la última cotización de Kraken.
- Los ETF y acciones cargados a mano valen el monto y la fecha de la carga. Para que se valúen solos al último cierre hacen falta dos cosas: la clave gratuita de Alpha Vantage en `ALPHAVANTAGE_API_KEY` y el símbolo de cada posición (`record_positions`). El valor cargado se mueve igual que el precio, así que no hace falta saber las unidades: una compra o venta se refleja al cargar un saldo nuevo. Un salto de más del 40% entre dos cierres (una división de acciones, por ejemplo) no se usa.
- Cada tipo y cada lugar se abre y muestra las cuentas que lo suman, con la fecha de su precio.
- Mes a mes usa el último saldo de cada cuenta. Si un mes no se cargó, repite el anterior y lo marca. Un mes con menos del 80% del total cargado aparece en gris, como parcial.
- Al abrirla se leen Kraken y las cotizaciones, como máximo cada 30 minutos (`/api/refresh`). Esa lectura no corre reglas ni toca el trading. Las cuentas cargadas a mano conservan su fecha.
- `lib/panel-calc.ts` tiene los cálculos, `scripts/panel-test.mjs` sus pruebas y `public/inicio.js` los gráficos.

### Gastos

- Cuánto se fue en cada categoría en el período que elijas: este mes, el pasado, el año, 12 meses, todo, un mes o año puntual, o dos fechas. Cada categoría se abre y muestra sus movimientos.
- Suma todas las carteras con movimientos. Si hay más de una, se puede ver cada una por separado. Los montos en otra moneda se convierten al último cambio leído.
- Los traspasos y la compra de vehículos no cuentan como gasto: figuran aparte. Las devoluciones restan.
- Un traspaso cuya nota nombra a Argentina o Paraguay se muestra como dinero enviado para ese viaje, en Gastos, Caja, Plan e Inicio. No suma como gasto ni antes ni después de cargar el detalle en la moneda de allá: lo que cuenta es ese detalle. Los países están en `DESTINATIONS`, en `lib/moneylover-parse.ts`.
- `/api/spending` entrega los movimientos y `public/gastos.js` filtra y dibuja. Sus pruebas están en `scripts/gastos-test.mjs`.

### Plan

- Muestra cuánto hay y cómo está repartido: por segmento, por destino del dinero y por posición de ETF y acciones. No lo compara con porcentajes ideales ni topes, por decisión del usuario.
- Cada cuenta tiene un destino: gasto diario, impuestos, reserva de emergencia, meta con fecha o invertible. Sin elección, se deduce solo lo evidente. Lo que no es dinero ni inversión (un vehículo, por ejemplo) figura como "Otros bienes".
- La única meta es el ahorro extra: un total entre dos meses, editable. Se guarda en `plans.data.extra`.
- El ahorro del mes sale de los movimientos, convertidos a AUD con la última cotización, o de un monto cargado a mano, que tiene prioridad.
- `lib/plan-calc.ts` tiene los cálculos y `scripts/plan-test.mjs`, sus pruebas. Herramientas: `get_plan`, `set_saving_goal`, `set_account_role`, `record_positions`.

### Trading (modo simulado)

- `lib/strategy.ts`: motor puro. Tendencia diaria sobre BTC/AUD: entra con cierre sobre la media de 50 días y el máximo de 20; sale bajo la media o por stop (móvil de 3 ATR, nunca por debajo del precio que protege el piso). Decide al cierre y ejecuta en la apertura siguiente, con 0,4% de comisión y 0,1% de deslizamiento.
- Mandato: capital, piso y objetivo los fija solo el usuario. Al objetivo vende todo y pasa a USDC; sin margen sobre el piso, termina en AUD. Un hueco de precio puede perforar el piso y queda registrado.
- `odds()`: Monte Carlo por bloques con el historial diario real de Kraken, con y sin la tendencia del período, contra comprar y mantener.
- `lib/trading.ts`: el paso diario lo corre la vigilancia. No hay código que envíe órdenes reales.
- Agente M, Teo Varela (Head of Trading), con las herramientas `get_trading_status` y `simulate_trading_plan`.

### Mandato con dinero real (Teo)

- Está apagado mientras no haya un mandato real activo: el servidor rechaza toda orden. Solo el usuario lo inicia, desde el tablero.
- Dos claves de Kraken: `KRAKEN_API_KEY/SECRET` (solo consulta) y `KRAKEN_TRADE_KEY/SECRET` (crear, modificar y cancelar órdenes; **nunca** retiro ni depósito).
- Se crea desde Trading → "Mandato con dinero real", escribiendo `DINERO REAL`. Antes de la fecha de inicio, toda orden se envía con `validate=true` (Kraken la valida sin ejecutarla).
- La primera orden real queda como propuesta en Decisiones; aprobarla la ejecuta, controlando de nuevo los límites al precio del momento.
- Límites en `lib/risk.ts` (los aplica el código, no el agente): BTC, ETH, SOL y XRP contra AUD al contado; una posición por moneda; stop-loss obligatorio cargado en Kraken; patrimonio con todos los stops ejecutados ≥ piso; mover un stop hacia abajo solo si el peor caso sigue sobre el piso; al objetivo vende todo y compra USDC; al piso vende todo y se detiene; la pausa global bloquea compras.
- Solo vende unidades registradas en el mandato: no toca el resto de tus monedas.
- Herramientas MCP de Teo: `market_snapshot`, `place_trade`, `close_position`, `update_stop`, `refresh_trading`, `check_trading_keys`.
- Pruebas: `npm run test:unit` (incluye `scripts/risk-test.mjs`) y `npm test` con el Kraken simulado (órdenes, stops, take profit, objetivo y USDC).

#### Universo abierto y Nora (agente N)
- Universo: pares al contado de Kraken contra AUD o USD, sin fiat ni estables (`lib/universe.ts`). BTC, ETH, SOL y XRP se operan contra AUD; el resto contra USD si existe.
- La caja del mandato tiene saldo en AUD y en USD; el motor convierte con AUD/USD cuando hace falta. Todo control de riesgo se hace en AUD; stops y take profits van en la moneda del par.
- BTC, ETH, SOL y XRP siempre operables; cualquier otra moneda solo si está en la lista vigente de Nora (`set_watchlist`, hasta 10, vence a los 4 días).
- Filtros de código al comprar: volumen 24 h ≥ AUD 150.000, spread ≤ 0,6 %, y fuera de las 4 principales, ≤ 35 % del patrimonio por moneda. El peor caso supone 1 % de deslizamiento en esas monedas (0,3 % en las principales).
- xStocks y derivados de Kraken no están disponibles para cuentas minoristas en Australia.
