# CajaNube POS — Especificación de Seguridad (Fase 0)

## 1. Invariantes de Datos
1. **Aislamiento de PII**: `/userProfiles/{uid}` solo puede ser leído/escrito por el propio propietario (`uid == request.auth.uid`) o el administrador global verificado.
2. **Master Gate Multi-Usuario**: Todo acceso a productos, ventas, sesiones de caja, movimientos y respaldos bajo `/businesses/{businessId}/**` exige pertenencia activa verificada mediante `get(/databases/$(database)/documents/businesses/$(businessId)/members/$(request.auth.uid))`.
3. **Anti-Escalada de Roles**: Un usuario no puede asignarse `admin` ni cambiar su propio rol en `members`. Solo el `ownerId` al crear su propio negocio puede crear su primer registro `admin`.
4. **Cierre Terminal de Caja y Ventas**: Una sesión de caja `cerrada` o una venta `cancelada` no puede ser modificada por usuarios no administradores.
5. **Integridad Temporal y Claves Estrictas**: `createdAt` y `updatedAt` se validan contra `request.time`. Toda operación `create` exige `hasAll` y `hasOnly`; toda operación `update` restringe campos con `affectedKeys().hasOnly(...)`.
6. **Correos Verificados**: Toda escritura de negocio exige `request.auth.token.email_verified == true`.
7. **List Queries Seguras**: `businessInvites` y `userProfiles` restringen `allow list` a `resource.data` propio.
8. **Secuencia Monotónica de SKUs**: `/businesses/{businessId}/counters/products` exige `lastSeq == existing().lastSeq + 1` en actualización y rol `canManageInventory`.

## 2. Dirty Dozen Payloads (deben devolver PERMISSION_DENIED)
1. Shadow field en `userProfiles` (`{ ..., isAdmin: true }`).
2. Spoofing de `ownerId` en `businesses` (`ownerId: "otro_usuario"`).
3. Usuario sin verificación (`email_verified: false`) creando un producto.
4. Cajero intentando cambiar su rol a `admin` en `members/{uid}`.
5. Cajero intentando eliminar un producto en `products/{id}`.
6. ID malicioso con >128 caracteres o caracteres inválidos en `productId`.
7. Inyección de string >140 chars en `product.name`.
8. Venta con `total < 0` o `items.size() > 100`.
9. Usuario ajeno leyendo `/userProfiles/{victimaUid}`.
10. Reabrir una `cashSession` cuyo estado actual ya es `'cerrada'` (sin ser admin).
11. Modificar `createdAt` o `businessId` en una actualización de producto.
12. Crear una invitación a nombre de otro negocio sin ser `admin` del negocio.
