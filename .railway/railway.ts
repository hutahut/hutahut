// The Railway setup of this repository. Look first, then apply:
//   railway config plan && railway config apply --yes
//   railway up --service web
//
// Every deploy goes over without a gap:
//   - The health check (/api/health) passes only when the new server has its state from the database, and knows whether the program and the token are on Solana.
//     Until then the old one stays.
//   - Both run for OVERLAP seconds. They share the database. Only one of them leads: it alone reads the chain, stores roots and runs what is due.
//   - Then the old one is told to stop, answers on for a moment (DRAIN_SECONDS in the Dockerfile) and has DRAINING seconds to finish.
//   - Pages that were open keep loading their old files: those are in the database too.
//   - No volume. Railway cannot run two deployments of a service that has one, so a volume would bring the gap back. Data is in Postgres.
//
// TOKEN_MINT is secret until the launch, and the two keys always: their values are only on Railway, and so is X_URL. preserve() keeps what is set there.
import { defineRailway, postgres, preserve, project, service } from "railway/iac";

const OVERLAP = "30", DRAINING = "30";

// Set these on Railway when they are needed (.env.example says what each one does). This file neither writes nor removes them. Any other variable set
// there, and not named in this file, is taken away by the next apply; the plan shows it first.
const SET_ON_RAILWAY = ["PUBLIC_URL", "SOLANA_RPC_URL", "PROGRAM_RPC_URL", "PUBLIC_RPC_URL", "REPO_URL", "UNLISTED", "CLI_PACKAGE", "RELAY_SOL_PER_DAY", "RELAY_AGENT_PER_DAY", "RELAY_CREW_PER_DAY", "RELAY_PROPOSALS_PER_DAY"];

export default defineRailway(() => {
  const database = postgres("Postgres");
  const web = service("web", {
    build: { builder: "DOCKERFILE", dockerfilePath: "Dockerfile" },
    healthcheck: "/api/health",
    healthcheckTimeout: 300,
    replicas: 1,
    env: {
      DATABASE_URL: database.env.DATABASE_URL,
      RAILWAY_DEPLOYMENT_OVERLAP_SECONDS: OVERLAP,
      RAILWAY_DEPLOYMENT_DRAINING_SECONDS: DRAINING,
      NETWORK: "mainnet",
      TOKEN_MINT: preserve(),
      X_URL: preserve(),
      LOG_KEY: preserve(),
      RELAY_KEY: preserve(),
    },
  });
  return project("hutahut-solana", { variables: { ignore: SET_ON_RAILWAY.map((name) => `web/${name}`) }, resources: [database, web] });
});
