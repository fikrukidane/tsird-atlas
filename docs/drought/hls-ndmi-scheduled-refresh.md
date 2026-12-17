# HLS NDMI scheduled refresh

The development workflow
`n8n/workflows/tsird-hls-ndmi-refresh-and-publish-v1.development.json` is a
guarded Saturday 10:00 Ethiopia-time workflow, approximately 01:00 Saturday
Dallas time in winter and 02:00 during daylight time, chosen for the
PowerMachine's likely overnight idle period. It also has a manual trigger.

It performs this sequence:

1. Start the fixed all-748-Tabia HLS monthly acquisition through the private
   drought runner.
2. Poll the runner until it reaches `development` or `degraded`, with the
   runner's existing 36-hour containment limit.
3. Invoke the existing automatic indicator publisher.
4. Publish only if the normal source-specific quality checks, complete HLS
   coverage checks, release validation, and native-raster checks pass.

If acquisition or validation fails, the existing public pointer is retained.
The workflow does not modify a TSIRD model, threshold, score, allocation tool,
or decision product. HLS remains experimental retained evidence.

## n8n installation

Copy the wrapper, its fixed Node runner client, and workflow into the n8n workflow mount using the same
protected deployment procedure used for the existing publisher:

```powershell
Copy-Item C:\docker\projects\tsird-atlas\n8n\publisher\tsird-hls-ndmi-refresh-and-publish-v1.sh `
  C:\docker\projects\n8n-platform\workflows\tsird-hls-ndmi-refresh-and-publish-v1.sh -Force
Copy-Item C:\docker\projects\tsird-atlas\n8n\publisher\tsird-hls-ndmi-runner-client-v1.js `
  C:\docker\projects\n8n-platform\workflows\tsird-hls-ndmi-runner-client-v1.js -Force
```

Import the JSON workflow into n8n, leave it inactive until the manual run is
tested, replace the fixed production-host placeholder with the already
verified host, then activate it. The n8n instance timezone must be
`Africa/Addis_Ababa`; the workflow records that timezone explicitly.

The wrapper expects the existing n8n publisher script and its restricted SSH
keys to be present. It accepts no provider credential, token, command, source
URL, or database statement from the workflow.

## Historical HLS

The DEV API now exposes retained HLS runs and read-only historical Tabia
features. The automatic publisher also packages HLS history as
`evidence-vegetation_moisture-*` assets, allowing the public Evidence month
selector to use the same structure as the other indicators after the next
validated release.
