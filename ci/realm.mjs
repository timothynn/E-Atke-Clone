import { writeFileSync } from "node:fs";
writeFileSync(
  process.env.WORK + "/realm.json",
  JSON.stringify({
    realm: "akte",
    enabled: true,
    sslRequired: "none",
    clients: [
      {
        clientId: "akte",
        enabled: true,
        publicClient: true,
        standardFlowEnabled: true,
        redirectUris: ["http://127.0.0.1:3319/api/session/callback"],
        attributes: {
          "pkce.code.challenge.method": "S256",
          "post.logout.redirect.uris": "http://127.0.0.1:3319/",
        },
        protocolMappers: [
          {
            name: "audience",
            protocol: "openid-connect",
            protocolMapper: "oidc-audience-mapper",
            config: {
              "included.client.audience": "akte",
              "access.token.claim": "true",
            },
          },
        ],
      },
    ],
    users: [
      {
        username: "officer",
        firstName: "Anna",
        lastName: "Weber",
        enabled: true,
        emailVerified: true,
        email: "sachbearbeiter@example.invalid",
        credentials: [
          {
            type: "password",
            value: process.env.KEY_PASSWORD,
            temporary: false,
          },
        ],
      },
    ],
  }),
);
