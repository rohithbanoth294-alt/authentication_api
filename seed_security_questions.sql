INSERT INTO security_questions (question)
VALUES
    ('What is your favourite food?'),
    ('What is your favourite colour?'),
    ('What is your childhood nickname?'),
    ('What is the name of your first school?'),
    ('What is your favourite movie?'),
    ('What is the name of your first pet?'),
    ('What is your favourite sport?'),
    ('What is your favourite place?')
ON CONFLICT (question) DO NOTHING;