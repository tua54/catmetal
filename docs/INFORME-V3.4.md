# Informe de la v3.4 — hallazgos H5 a H10 de la prueba del usuario

Rama `feat/v3-coladas` · tag local `v3.4.0-rc1` · sin push. Principio de la ronda: «entre más práctico, mejor». Todo lo de la v3 a la v3.3 sigue vigente.

## Resumen

- **G1 (H10)**: las claves de caché ya no chocan entre `useQuery` y `useInfiniteQuery`, con una prueba estática que lo vigila en todo el código.
- **G2 (H8)**: las pantallas, los informes y el Excel de la v3 muestran los nombres del catálogo y no las claves internas, a través de una sola función de etiquetas.
- **G3 (H5-bis)**: «Qué se produjo» muestra los productos de las órdenes pendientes de la clase. Las demás clases de la familia van en «Otras clases». No hay buscador ni botón de agregar.
- **G4 (H9)**: la colada se registra en dos momentos.
  - Se guarda con la carga al fundir.
  - Las piezas se registran al desmoldar, también sin conexión.
  - Para cerrar hacen falta piezas, o marcar «Colada sin piezas buenas» con una observación.
  - El cierre automático no cierra una colada sin piezas y la avisa en rojo.
- **G5 (H7)**: corrección de una falla. El administrador podía solicitar correcciones; ahora recibe 403.
  - Solo el supervisor solicita, y la corrección cubre toda la colada: carga, consumibles, piezas y observación.
  - El administrador aprueba o rechaza, y fuera del mes puede «Reabrir».
  - Al aprobar, las cargas sobrantes se anulan y no se borra nada.
- **G6 (H6) y G7**: el administrador pasa de 11 pestañas a 8 y el coordinador de 9 a 6. Lo de la v2 queda tras `VITE_ETAPAS_COMPLETAS`, sin borrar nada, y las direcciones viejas redirigen.

## Tabla G1–G7

| Tarea | Hallazgo | Estado | Commit | Prueba principal |
|---|---|---|---|---|
| G0 | — | Hecha | `6f54252` | — |
| G1 | H10 claves de caché | Hecha | `52a7bba` | `apps/web/src/lib/claves-cache.test.ts`, `correcciones-v22.test.tsx` (regresión) |
| G2 | H8 nombres reales | Hecha | `54d3004` | `apps/web/src/pages/v3/etiquetas-v3.test.tsx` |
| G3 | H5 / H5-bis productos de las órdenes pendientes | Hecha | `0960893` | `ColadaNuevaPage.test.tsx`, worker `v3-api-pours.test.ts` |
| G4 | H9 colada en dos momentos | Hecha | `724dd25` (ADR 0066), `9725d38` | `MisColadas.test.tsx`, `colada-dos-momentos.test.ts`, worker `v3-api-pours.test.ts`, `v3-push-colada.test.ts` |
| G5 | H7 corrección solo del supervisor, toda la colada | Hecha (corrige una falla) | `f435959` (ADR 0067), `19a009a` | worker `v3-api-correcciones.test.ts` (7, de las cuales 3 fallaban con el código anterior); web `CorreccionesColadas.test.tsx` (8, de las cuales 5 fallaban antes); matriz de permisos y CSRF |
| G6 | H6 menú del administrador | Hecha | `ec83b11` (ADR 0068), `711f840` | `menu-admin-v34.test.tsx` (12), `admin-v34.test.tsx` (5), E2E `v34-menus.spec.ts` |
| G7 | Menú del coordinador | Hecha (mismo commit que G6, porque comparten `rutas.tsx`) | `711f840` | `menu-coordinador-v34.test.tsx` (7), `TableroCoordinador.test.tsx` (2), E2E `v34-menus.spec.ts` |

## Menús finales (interruptor `VITE_ETAPAS_COMPLETAS` apagado, el valor por defecto)

| Perfil | Antes | Después |
|---|---|---|
| Supervisor | Qué producir · Nueva colada · Mis coladas | Sin cambios (v3.3) |
| Coordinador | Órdenes de producción · Requerimiento · Coladas por aprobar · Pendientes · Tablero de etapas y rechazos · Productos · Productos sin clase · Órdenes de compra · Devoluciones | **Tablero** (inicio: indicador del día + «Colada sin piezas de ayer» + consolidado) · **Órdenes de compra** · **Requerimiento** · **Aprobar coladas** · **Devoluciones** · **Productos** |
| Administrador | Tablero general · Aprobaciones · Correcciones · Historial · Usuarios · Órdenes de compra · Devoluciones · Informes · Correcciones de coladas · Coladas cerradas · Informes de coladas | **Informes** (inicio) · **Correcciones de coladas** · **Coladas** · **Devoluciones** · **Órdenes de compra** · **Historial** · **Usuarios** · **Configuración** |

Qué se ocultó y dónde quedó:

- **Coordinador**:
  - Órdenes de producción por etapas (lista, nueva y detalle), Tablero de etapas y rechazos y Pendientes pasan detrás del interruptor y sus direcciones llevan al Tablero.
  - El consolidado de «Pendientes» quedó dentro del Tablero.
  - «Productos sin clase» es ahora un botón dentro de Productos.
- **Administrador**:
  - Tablero general, Aprobaciones, Correcciones de órdenes de la v2 y los informes de la v2.2 pasan detrás del interruptor y llevan a Informes.
  - Los interruptores de etapas pasaron del informe a Configuración (P58).

Con el interruptor encendido, los menús anteriores siguen completos (hay pruebas).

## Cambios de datos y de contrato

- **Migración 0020** (solo hacia adelante):
  - `pour_charges` gana `correccion_id`, `anulada` y `updated_at`.
  - `pours` gana `reabierta_at`.
  - El trigger `pour_charges_inmutable` se angosta: solo cambian `cantidad` y `anulada`, y solo con una corrección aprobada de esa colada en el mismo instante. La prueba por SQL confirma que sin corrección falla.
- **API**:
  - `POST /pours/:id/corrections` ahora exige `produccion.reportar`.
  - Su cuerpo admite `cargas` y `observacion` opcionales; `renglones` puede ir vacío para no cambiar las piezas.
  - Nueva ruta `POST /pours/:id/reopen`, que exige `correcciones.registrar`.
  - Las correcciones guardadas antes de la v3.4 (arreglos de renglones) se siguen leyendo.
  - Nuevo tipo de mutación `colada3.piezas` en el outbox. Es aditivo: lo que ya está en las tablets sigue valiendo.
- **Pruebas guardianas completadas**, nunca debilitadas:
  - Matriz de permisos: corrections queda en `[400, 403, 403]` y la nueva `reopen` en `[403, 403, 404]`.
  - CSRF pasa de 40 a 41 rutas de escritura.
  - Lista de `TIPOS_MUTACION` actualizada.
  - `POST /pours/:id/close` pasa a la lista con cuerpo JSON.
- **Supuestos y ADR**:
  - Supuestos P56 a P58 registrados en `docs/preguntas-abiertas.md`.
  - P52 cambia: el administrador ya no solicita.
  - ADR 0066, 0067 y 0068.

## Verificación hecha en esta máquina

Por el límite de memoria se corrió solo lo tocado: vitest con `--maxWorkers=1` y Playwright con `--workers=1` en Chromium.

- **Worker**:
  - `v3-api-correcciones` 7/7.
  - Transversales: matriz, errores, auditoría, CSRF y seguridad, más `v2-matriz-rutas`: 852/853 en la primera corrida; el fallo era el conteo fijo de rutas, ya completado, y CSRF quedó en 87/87.
  - Esquema e integridad, `v3-api-pours`, informes, filtros y `v3-push-colada`: 283/283.
- **Web**: las suites tocadas pasan en verde. Entre ellas:
  - Correcciones 8/8.
  - Menús 12, 7 y 6 (supervisor).
  - Pantallas del administrador 5/5 y Tablero 2/2.
  - Rutas, admin, informes, devoluciones, etiquetas, claves de caché, coordinador y productos: 112 + 105 + 67 + 23 pruebas.
- **Typecheck** de worker, shared, web y raíz (E2E): sin errores. **ESLint** y **Prettier** de los archivos tocados: limpios.
- **E2E**: Chromium, `--workers=1`, con axe:
  - `e2e/v34-menus.spec.ts` 3/3: menú del administrador y cada sección, menú y Tablero del coordinador, y corrección de toda la colada de punta a punta (el administrador recibe 403 al solicitar).
  - Relacionadas (v2-permisos, v33-menu-supervisor, v3-colada, v31-flujos, v2-accesibilidad, v2-recepcion-compras): 12 en verde, 4 saltadas (pantallas de la v2 ocultas tras el interruptor) y 2 fallos.
    - **`v3-colada`**: la prueba buscaba la etiqueta vieja «Buenas · CÓDIGO». G3 la cambió a «Buenas de CÓDIGO» y esta E2E no se actualizó en ese commit; ya se corrigió en la prueba. **No se volvió a correr.**
    - **`v2-recepcion-compras` › asignaciones** (órdenes de producción de la v2 → órdenes de compra): falló por tiempo agotado («locator.click: Test ended»). Claude Code detuvo la repetición que debía mostrar el detalle porque el equipo se quedó sin memoria, y no se relanzó. **No se sabe si la causa es la v3.4**; queda abierto para el CI.
  - Al cierre no queda ningún proceso node, workerd, wrangler, vitest ni Playwright.
- **Navegador de Playwright**: la carpeta `ms-playwright` ya no estaba en la máquina, así que se reinstaló Chromium con `playwright install chromium`, el mismo comando de `test:e2e:instalar`.

## Lo que queda para el CI y el equipo humano

- **Primero**: `e2e/v3-colada.spec.ts` (corregida y sin volver a correr) y `e2e/v2-recepcion-compras.spec.ts` › asignaciones (falló aquí y la causa no se pudo ver).
- Suite completa (`pnpm test`), E2E completos en Chromium y WebKit y `pnpm format:check` completo. Una corrida con `E2E_ETAPAS_COMPLETAS=true`, que cubre las pantallas de la v2 que ahora se saltan por defecto.
- Cobertura ≥ 80 %, `pnpm audit --prod`, Lighthouse ≥ 90 y las 20 repeticiones de concurrencia.
- Aplicar la migración 0020 en staging antes que en producción. Probar en tablet la colada en dos momentos sin conexión.
- Confirmar con el cliente los supuestos P57 y P58.
- Push de la rama y PR, después de auditar. Luego staging → tablet → producción.

## Mapa de commits

```
711f840 feat(web): menús del administrador y del coordinador con la v3
ec83b11 docs(adr): menús del administrador y del coordinador con la v3 (0068)
19a009a fix(coladas): corrección de toda la colada, solo del supervisor
f435959 docs(adr): corrección de toda la colada, solo del supervisor (0067)
9725d38 feat(coladas): colada en dos momentos, carga al fundir y piezas al desmoldar
724dd25 docs(adr): colada en dos momentos (0066)
0960893 feat(web): qué se produjo con los productos de las órdenes pendientes
54d3004 feat(web): nombres del catálogo en vez de claves internas en la v3
52a7bba test(web): claves de caché sin choques entre useQuery y useInfiniteQuery
6f54252 chore: iniciar v3.4
```

A estos se suma el commit de cierre `docs: informe de la v3.4`, que incluye este informe, el manual y el progreso.
