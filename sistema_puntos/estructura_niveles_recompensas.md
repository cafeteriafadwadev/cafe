# Estructura de Niveles y Recompensas — Sistema de Puntos

**Base:** 10 puntos por cada 1.000 CLP gastados (1 punto por cada $100) → cada visita típica ($5.000 CLP) = **50 puntos**.

**Supuestos usados:**
- Ticket promedio: $5.000 CLP
- Cliente "frecuente": 1 visita por mes (ideal)
## 1. Niveles de estatus (gasto acumulado en 12 meses)

| Nivel | Frecuencia aproximada | Gasto anual | Puntos/año | Multiplicador | Beneficios extra |
|---|---|---|---|---|---|
| ☕ **Bronce** | Ocasional (<1x/mes) | $0 – $59.000 | 0 – 590 pts | 1x | Bienvenida: 10 puntos al registrarse |
| 🥈 **Plata** | ~1 visita/mes (cliente frecuente) | $60.000 – $119.000 | 600 – 1.190 pts | 1.15x | Upgrade de tamaño gratis 1x/mes, acceso anticipado a novedades, ofertras personalizadas
| 🥇 **Oro** | 2+ visitas/mes | $120.000+ | 1.200+ pts | 1.3x |Bebida gratis de cumpleaños, bebida gratis trimensual automática (té, café, latte o capuccino mediano) |

- El cliente "frecuente" (1x/mes) llega a **Plata** en un año — es la referencia central del programa, no un extremo inalcanzable.
- **Oro** es el nivel superior: concentra todos los beneficios premium y se alcanza duplicando la frecuencia base.
- **Evaluación:** revisión de nivel cada 12 meses (rolling).
- **Degradación suave:** si baja de umbral, cae solo un nivel, no directo a Bronce.

## 2. Catálogo de recompensas (canje de puntos)

| Puntos | Visitas aprox. necesarias | Gasto equivalente | Recompensa |
|---|---|---|---|
| 150 pts | 3 visitas | $15.000 | Té en sobre gratis  |
| 150 pts | 3 visitas | $15.000 | Media luna o pack de pancitos |
| 250 pts | 5 visitas | $25.000 | Upgrade de tamaño gratis |
| 250 pts | 5 visitas | $25.000 | Sopa del día (sólo días de semana) |
| 250 pts | 5 visitas | $25.000 | Té rojo con maramie |
| 350 pts | 7 visitas | $35.000 | Trufa |
| 500 pts | 10 visitas | $50.000 | Café de grano (drip/americano) gratis |
| 500 pts | 10 visitas | $50.000 | Espresso o café turco |
| 500 pts | 10 visitas | $50.000 | Waffle solo |
| 500 pts | 10 visitas | $50.000 | Chai latte, café bombón o ice coffee |
| 600 pts | 12 visitas (~1 año de cliente frecuente) | $60.000 | Bebida especialidad gratis (latte, capuccino) |
| 600 pts | 12 visitas (~1 año de cliente frecuente) | $60.000 | Ice latte o capuccino ice |
| 600 pts | 12 visitas (~1 año de cliente frecuente) | $60.000 | Té matcha (con agua o latte) |
| 900 pts | 18 visitas | $90.000 | Waffle con salsa y topping |
| 900 pts | 18 visitas | $90.000 | Frappé |
| 1.200 pts | 24 visitas | $120.000 | Combo bebida + pastelería (media luna o waffle solo) |

Retorno de valor: entre ~2% y ~10% del gasto a precio de venta según la recompensa (la mayoría entre 4% y 6%). El costo real para la cafetería es de alrededor del 1% del gasto o menos — margen sano y recompensas alcanzables en semanas/meses, no años.

## 3. Mecánicas de gamificación

- **Bono de regularidad:** 1 visita al mes durante 2 meses seguidos → +10 puntos extra (refuerza el comportamiento "frecuente").
- **Días de doble puntos:** lunes/martes → 1,5x puntos (para nivelar demanda en días bajos).
- **Bono de cumpleaños:** 20 puntos
- **Expiración de puntos:** 12 meses de inactividad (coincide con el ciclo de evaluación de nivel).

## 4. Resumen de la lógica

```
Compra ($X CLP) → Puntos = (X ÷ 100) × multiplicador de nivel
Puntos acumulados → Canje inmediato (catálogo) o acumulación para subir de nivel
Gasto anual acumulado → Determina nivel de estatus (Bronce/Plata/Oro)
```
