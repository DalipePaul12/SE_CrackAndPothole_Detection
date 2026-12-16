# Contractor directions on Cloud Run

Snap2Fix requests routes from Geoapify through the backend. A visible GPS dot
only confirms that the browser provided a location. A route is also required
before Start becomes available.

## Configure production

1. Open [Cloud Run](https://console.cloud.google.com/run) and select
   **snap2fix-backend** in **asia-southeast1**. Identify the service account
   used by the running revision under Security.
2. In the same project, open [Secret Manager](https://console.cloud.google.com/security/secret-manager).
   Enable its API if prompted. Create the secret `GEOAPIFY_ROUTING_KEY` with
   the raw API key from [Geoapify](https://myprojects.geoapify.com/). For an
   existing secret, use an enabled version containing the intended key.
3. Grant the Cloud Run runtime service account **Secret Manager Secret Accessor**
   on this secret. The build only needs the version number.
4. Open **Edit & deploy new revision** on the Cloud Run service. Under
   **Containers → Variables & Secrets**, replace any plain variable of the
   same name with **Reference a secret**. Set the environment variable name
   and secret name to `GEOAPIFY_ROUTING_KEY`. Select the numeric version
   from step 2 and deploy. Verify the ready revision receives traffic.
5. Leave the Cloud Build substitution `_GEOAPIFY_SECRET_VERSION` empty to
   inherit the service configuration. To manage the binding through the
   build trigger, set it to the provisioned version number, such as `1`.
   Update that number when rotating the key. Never pass the key as a substitution.

The secret can also be bound to the current image before deploying the UI
changes. See [Cloud Run secret configuration](https://cloud.google.com/run/docs/configuring/services/secrets).
Use `backend/.env` for local development only and restart the API after
changing it. Keep the key out of Git, browser variables, Vercel and request logs.

## Verify the live service

On the HTTPS production site, sign in as a contractor and open an assigned
project with a valid road pin. Select **Get directions** and allow precise
location access. Verify Driving and Walking each return a route, time,
distance and steps. Confirm Start opens guidance, switching apps and returning
resumes GPS, and ending guidance returns to the map. Test on iOS Safari,
Android Chrome and Brave, iPad Safari and desktop Chrome or Edge.

Check the status of `POST /api/v1/directions/projects/{project_id}` without
recording the request body or authorization header. A successful response is
HTTP 200. A successful health check alone does not exercise routing.

| Symptom | Check |
| --- | --- |
| 503 with `directions_configuration` | Inspect the serving revision's secret reference. Startup logs flag a missing or blank value. A provider denial in the logs means the key or its server access restrictions need review. |
| 429 | Wait before retrying. Check the app request limit and Geoapify quota. |
| 502 | Retry after checking provider availability and connectivity. |
| No GPS fix | Check browser and device location permissions. A manually selected start supports preview only. |

If a new revision fails to start, restore traffic to the previous ready
revision and check the runtime account's access to the selected secret version.
