# Arquitectura de navegación: dos paneles

Decisión de producto aprobada por la propietaria: únicamente dos paneles principales.

- `/platform`: administración global exclusiva de la propietaria de la plataforma. Empresas, usuarios, catálogo, permisos, consumo, auditoría, proveedores y facturación global.
- `/workspace`: espacio empresarial. Perfil, equipo, catálogo autorizado, configuración de agentes, ejecución, memoria, historial, integraciones y facturación propia según rol.

Las rutas `/workspace/agents/[agent]` y `/platform/organizations/[id]` son vistas subordinadas de sus respectivos paneles, no paneles independientes. Deben conservar navegación de regreso y controles de autorización. No crear un tercer dashboard ni un portal separado de configuración de agentes. Las futuras funcionalidades se integrarán dentro de estos dos espacios. Las operaciones de administración global no se conceden a administradores empresariales. Los controles de configuración empresarial requieren autorización del servidor y aislamiento por organización.

Esta decisión describe la arquitectura objetivo; no implica que todos los módulos enumerados estén implementados o validados.
