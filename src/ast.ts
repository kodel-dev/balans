import type { SourceSpan } from "./span.js";

export interface NodeBase {
  span: SourceSpan;
}

export type ComparisonOperator = "==" | "!=" | "<" | "<=" | ">" | ">=";
export type AssignmentOperator = "=" | "+=" | "-=" | "*=" | "/=";
export type BinaryOperator = "or" | "and" | ComparisonOperator | "+" | "-" | "*" | "/";
export type UnaryOperator = "-" | "not";

export interface ProgramNode extends NodeBase {
  type: "Program";
  body: StatementNode[];
}

export interface ResourceDecl extends NodeBase {
  type: "ResourceDecl";
  name: string;
  initial: number;
  min?: number;
  max?: number;
}

export interface ParamDecl extends NodeBase {
  type: "ParamDecl";
  name: string;
  value: number;
}

export interface FlowDecl extends NodeBase {
  type: "FlowDecl";
  kind: "faucet" | "sink";
  name: string;
  amount: ExprNode;
  resource: string;
  interval: number;
  unit: string;
  condition?: ExprNode;
}

export interface RuleDecl extends NodeBase {
  type: "RuleDecl";
  name: string;
  condition?: ExprNode;
  actions: ActionNode[];
}

export interface ActionNode extends NodeBase {
  type: "Action";
  target: string;
  operator: AssignmentOperator;
  value: ExprNode;
}

export interface SimulateStmt extends NodeBase {
  type: "SimulateStmt";
  duration: number;
  unit: string;
  runs?: number;
  seed?: number;
}

export interface AssertStmt extends NodeBase {
  type: "AssertStmt";
  resource: string;
  metric: string;
  operator: ComparisonOperator;
  value: number;
}

export interface NumberLiteral extends NodeBase {
  type: "NumberLiteral";
  value: number;
}

export interface Identifier extends NodeBase {
  type: "Identifier";
  name: string;
}

export interface UnaryExpr extends NodeBase {
  type: "UnaryExpr";
  operator: UnaryOperator;
  operand: ExprNode;
}

export interface BinaryExpr extends NodeBase {
  type: "BinaryExpr";
  operator: BinaryOperator;
  left: ExprNode;
  right: ExprNode;
}

export interface CallExpr extends NodeBase {
  type: "CallExpr";
  callee: string;
  args: ExprNode[];
}

export type ExprNode = NumberLiteral | Identifier | UnaryExpr | BinaryExpr | CallExpr;
export type StatementNode = ResourceDecl | ParamDecl | FlowDecl | RuleDecl | SimulateStmt | AssertStmt;
export type ASTNode = ProgramNode | StatementNode | ActionNode | ExprNode;
