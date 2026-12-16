-- Apply separately after the optional stage-only tables are reviewed. No writes/grants to PUBLIC.
GRANT SELECT ON nextos_portal_pilot.approved_client_pdf_version TO nextos_app_portal;
