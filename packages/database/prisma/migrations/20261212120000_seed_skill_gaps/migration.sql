-- Seed: skills used by seeded users and tasks that had no suggestion yet
INSERT INTO "skills" ("id","name","slug","category") VALUES
('skill_arbitration','Arbitration','arbitration','Other'),
('skill_evm-forensics','EVM forensics','evm-forensics','Security & QA'),
('skill_reentrancy','Reentrancy','reentrancy','Security & QA'),
('skill_relayers','Relayers','relayers','Blockchain'),
('skill_web3-ux','Web3 UX','web3-ux','Design & Content')
ON CONFLICT DO NOTHING;
