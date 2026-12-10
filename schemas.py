from pydantic import BaseModel, EmailStr, Field, field_validator


class SecurityAnswerCreate(BaseModel):
    question_id: int = Field(gt=0)
    answer: str = Field(min_length=1, max_length=200)

    @field_validator("answer")
    @classmethod
    def validate_answer(cls, value: str):
        value = value.strip()
        if not value:
            raise ValueError("Security answer cannot be empty")
        return value


class UserCreate(BaseModel):
    username: str = Field(min_length=3, max_length=50)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    security_answers: list[SecurityAnswerCreate] = Field(
        min_length=3, max_length=3
    )

    @field_validator("security_answers")
    @classmethod
    def validate_unique_questions(cls, value):
        question_ids = [item.question_id for item in value]

        if len(set(question_ids)) != len(question_ids):
            raise ValueError("Security questions must be different")

        return value


class UserLogin(BaseModel):
    username: str
    password: str


class SecurityAnswersSetup(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    security_answers: list[SecurityAnswerCreate] = Field(
        min_length=3, max_length=3
    )

    @field_validator("security_answers")
    @classmethod
    def validate_unique_questions(cls, value):
        question_ids = [item.question_id for item in value]

        if len(set(question_ids)) != len(question_ids):
            raise ValueError("Security questions must be different")

        return value