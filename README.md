# SmartBasket AI

ERP local para el reabastecimiento de bodegas de Lima. Convierte las ventas del día en una **lista de pedido con semáforo** y explica el motivo de cada cantidad sugerida. Funciona sin internet ni pago mensual.

Proyecto del curso **Modelamiento de Negocio** - Big Data y Ciencia de Datos (Tecsup - 2026-II) validado con la metodología **Lean Startup**.

![Pantalla de inicio](docs/img/inicio.jpg)

## El problema

En la mayoría de bodegas el pedido se hace "a ojo", y quien ve lo que falta en el mostrador no suele ser quien decide la compra. En la encuesta a 15 negocios encontramos que:

- en 9 de 15 decide el dueño,
- 8 de 15 tienen productos parados más de un mes,
- 9 de 15 compraron de más por una oferta del proveedor.

## Qué hace

| Pantalla | Para qué sirve |
|---|---|
| Inicio | Qué pedir hoy o pronto, dinero parado, ventas de 7 días |
| Cargar ventas | Importar el CSV de la caja o registrar una venta rápida |
| Registrar compra | Formulario o plantilla de Excel, con revisión antes de guardar |
| Inventario y Stock | Stock, días de cobertura y valor al costo |
| Sugerencias de compra | Cantidades para cubrir el plazo del proveedor + 7 días |
| Mercadería estancada | Productos con 14 días o más sin venta y el capital inmovilizado |
| Lista de pedido | Semáforo, motivo de cada cantidad y copia lista para WhatsApp |
| Combos | Combos de dos productos para venta cruzada |

Hay dos perfiles: **Rosa (dueña)**, que ve todo y aprueba el pedido, y **Diego (encargado)**, que registra ventas sin ver costos ni compras.

### Lógica de la recomendación

Usamos una fórmula simple a propósito, para que el resultado se pueda explicar:

- **Días de cobertura** = stock actual ÷ ventas diarias promedio
- **Estado**: 🔴 *Pedir hoy* si se acaba antes de que llegue el pedido · 🟠 *Pedir pronto* si se acaba poco después del plazo del proveedor · 🟢 si alcanza
- **Cantidad sugerida** = ventas diarias × (plazo del proveedor + 7 días de reserva) − stock actual

Ejemplo: la avena se vende a 3.2 u/día, el proveedor tarda 2 días y no queda stock → 3.2 × 9 = 28.8 ≈ **29 unidades**.

![Lista de pedido](docs/img/pedido.jpg)

## Cómo usarlo

### Modo demo (sin servidor)

Abre `index.html` en Chrome, Edge o Firefox. Los datos son simulados y se guardan en el navegador.

| Perfil | Clave |
|---|---|
| Rosa (dueña) | `1234` |
| Diego (encargado) | `5678` |

### Con historial en Databricks (opcional)

`server.js` es una API en Node.js que guarda el historial de ventas en una tabla Delta de un **Databricks SQL Warehouse**.

```bash
cp .env.example .env   # completa hostname, http path y token
npm start
```

Luego abre `http://localhost:3000` y, en *Cargar ventas*, usa **Comprobar conexión** y **Preparar tabla**. La importación hace `MERGE` por fecha + producto para no duplicar registros.

Formato del CSV (`fecha` y `precio` son opcionales):

```csv
fecha,producto,cantidad,precio
2026-01-03,Avena 900 g,4,7.50
2026-01-03,Leche evaporada 400 g,6,4.50
```

> El token va solo en `.env`, que está excluido de Git.

## Tecnologías

HTML · CSS · JavaScript · Node.js · Databricks SQL (Delta Lake) · SheetJS

## Validación (Lean Startup)

- 3 entrevistas y 2 encuestas de 15 respuestas
- Lean Canvas, Business Model Canvas y 7 hipótesis con umbral
- Prueba del prototipo con 22 personas: 18 entendieron el semáforo y 17 registraron igual o más rápido
- Experimentos planificados: piloto en la PC del negocio, prueba de humo con reserva y pedido concierge

El informe completo está en [`docs/Informe_SmartBasket_AI_Lean_Startup.pdf`](docs/Informe_SmartBasket_AI_Lean_Startup.pdf).

## Equipo

- Vargas Lifonzo, José
- Gonzalez Zorrilla, Guillermo
- Puente Cabello, Kalheb
- Ccesa Perez, Alvaro
- Collavino Roman, Rodrigo

Docente: Omar Castañeda Rodriguez
