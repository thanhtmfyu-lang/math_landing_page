/** Private score view: no answer keys, contact data, rank or other students. */
export type GradeQuestion={number:number;part:string;earned:number|null;maximum:number|null};
export type GradeAttempt={number:number;submittedAt:number;score:number|null;questions:GradeQuestion[]};
export type GradeHomework={lessonCode:string;title:string;date:string;assignedAt:number;dueAt:number|null;bestScore:number|null;submittedAt:number|null;status:string;attempts:GradeAttempt[]};
export type GradeMonthly={month:string;paper:number;score:number|null;status:string};
export type GradeReport={generatedAt:number;homework:GradeHomework[];monthly:GradeMonthly[]};
