-- Register v1.6.0 while retaining all historical deployment tuples.
ALTER TABLE zhiban_bridge.deployment_registry
  DROP CONSTRAINT deployment_registry_provider_versions_check,
  ADD CONSTRAINT deployment_registry_provider_versions_check CHECK (
    (storage_version='0.31.1' AND dsl_version='0.11.2' AND renderer_version='0.1.11') OR
    (official_sha='a9da60b3b4adb429369c0da13d5637a904ead2b0' AND
     storage_version='0.37.3' AND dsl_version='0.11.3' AND renderer_version='0.1.14') OR
    (official_sha='c0f296aa36096ec3d1e1e2b94a7a48e20075e0a1' AND
     storage_version='0.38.1' AND dsl_version='0.12.0' AND renderer_version='0.2.0') OR
    (official_sha='5c3531cef7f8c8e61a0cacf261a410b3e1f44f3b' AND
     storage_version='0.39.3' AND dsl_version='0.13.0' AND renderer_version='0.2.0') OR
    (official_sha='98a57ebedc3e311e669de17366adb1c20129b7cc' AND
     storage_version='0.39.4' AND dsl_version='0.13.0' AND renderer_version='0.2.4') OR
    (official_sha='acdcf4e0094d4143687c0100ff52224b4c959274' AND
     storage_version='0.39.5' AND dsl_version='0.13.0' AND renderer_version='0.2.5')
  );
