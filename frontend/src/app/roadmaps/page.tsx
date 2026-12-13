'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { 
  Layers, 
  ArrowRight, 
  Compass, 
  Terminal, 
  Cpu, 
  Cloud, 
  Database, 
  Brain, 
  Sparkles, 
  CheckCircle2 
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';

interface CareerTrack {
  id: string;
  title: string;
  badge: string;
  tagline: string;
  icon: React.ReactNode;
  phases: {
    number: string;
    title: string;
    description: string;
    courseLinks: { name: string; slug: string }[];
  }[];
}

const CAREER_TRACKS: CareerTrack[] = [
  {
    id: 'full-stack',
    title: 'Full-Stack Engineer',
    badge: 'End-to-End Product Engineering',
    tagline: 'Master the complete stack from reactive frontends to distributed backends, robust database models, and cloud CI/CD delivery.',
    icon: <Terminal className="h-4 w-4 text-blue-400" />,
    phases: [
      {
        number: 'Phase 1',
        title: 'CS Foundations & Algorithmic Problem Solving',
        description: 'Binary logic, memory hierarchy, system runtimes, arrays, trees, heaps, and algorithmic efficiency.',
        courseLinks: [
          { name: 'Computer Fundamentals', slug: 'computerfundamentals' },
          { name: 'Data Structures & Algorithms', slug: 'dsa' },
        ],
      },
      {
        number: 'Phase 2',
        title: 'Modern Frontend Engineering',
        description: 'ES6+ JavaScript mechanics, DOM & event bubbling, React component architecture, and Next.js App Router.',
        courseLinks: [
          { name: 'JavaScript Deep Dive', slug: 'javascript' },
          { name: 'React Architecture', slug: 'react' },
          { name: 'Next.js Full Stack', slug: 'nextjs' },
        ],
      },
      {
        number: 'Phase 3',
        title: 'Backend Runtime & REST/Microservices APIs',
        description: 'Node.js event loop, Java multi-threading, Spring Boot IoC & REST, and enterprise NestJS microservices.',
        courseLinks: [
          { name: 'Node.js Architecture', slug: 'nodejs' },
          { name: 'Spring Boot 3 & 4 Backend', slug: 'springboot' },
          { name: 'NestJS Microservices', slug: 'nestjs' },
        ],
      },
      {
        number: 'Phase 4',
        title: 'Database Modeling & Distributed Caching',
        description: 'ACID guarantees, indexing theory, query execution plans, document models, and Redis caching topologies.',
        courseLinks: [
          { name: 'Database Systems & Internals', slug: 'databasesfundamentals' },
          { name: 'PostgreSQL Architecture & Mastery', slug: 'postgresql' },
          { name: 'MySQL & Relational Design', slug: 'mysql' },
          { name: 'MongoDB Architecture', slug: 'mongodb' },
          { name: 'Redis In-Memory & Caching', slug: 'redis' },
        ],
      },
      {
        number: 'Phase 5',
        title: 'Software Engineering & Low-Level Design',
        description: 'Object-oriented modeling, SOLID design principles, structural and behavioral design patterns.',
        courseLinks: [
          { name: 'Low-Level Design (LLD)', slug: 'lld' },
        ],
      },
      {
        number: 'Phase 6',
        title: 'Cloud & CI/CD Deployment',
        description: 'Containerizing services with Docker, cloud infrastructure with AWS, and automated GitHub Actions workflows.',
        courseLinks: [
          { name: 'Docker Containerization', slug: 'docker' },
          { name: 'Amazon Web Services (AWS)', slug: 'aws' },
          { name: 'GitHub Actions CI/CD', slug: 'githubactions' },
        ],
      },
    ],
  },
  {
    id: 'backend',
    title: 'Backend Engineer',
    badge: 'High-Throughput Systems',
    tagline: 'Architect core business logic, resilient microservices, distributed transaction management, and low-latency database engines.',
    icon: <Database className="h-4 w-4 text-emerald-400" />,
    phases: [
      {
        number: 'Phase 1',
        title: 'OS Internals, Concurrency & Networking',
        description: 'Process management, kernel I/O, thread sync, TCP/UDP sockets, TLS handshakes, HTTP protocols, and shell scripting.',
        courseLinks: [
          { name: 'Operating Systems', slug: 'operatingsystems' },
          { name: 'Shell Scripting', slug: 'shellscripting' },
          { name: 'Computer Networking', slug: 'networking' },
        ],
      },
      {
        number: 'Phase 2',
        title: 'Data Structures & Algorithmic Optimization',
        description: 'Tree balancing, graph traversals, Dijkstra/MST, dynamic programming, and production cache design.',
        courseLinks: [
          { name: 'Data Structures & Algorithms', slug: 'dsa' },
        ],
      },
      {
        number: 'Phase 3',
        title: 'Backend Runtimes & Concurrent Processing',
        description: 'Java multi-threading, JVM memory management, Spring Boot 3 enterprise stack, and event-driven Node.js.',
        courseLinks: [
          { name: 'Java Master Track', slug: 'java' },
          { name: 'Spring Boot 3 & 4 Backend', slug: 'springboot' },
          { name: 'Node.js Architecture', slug: 'nodejs' },
          { name: 'Frappe Framework & ERPNext', slug: 'frappe' },
        ],
      },
      {
        number: 'Phase 4',
        title: 'Database Architecture & Transactional Systems',
        description: 'Relational query optimization, B-Tree and LSM storage engines, distributed sharding, and high-volume Redis clusters.',
        courseLinks: [
          { name: 'Database Systems & Internals', slug: 'databasesfundamentals' },
          { name: 'PostgreSQL Architecture & Mastery', slug: 'postgresql' },
          { name: 'MySQL & Relational Design', slug: 'mysql' },
          { name: 'Redis In-Memory & Caching', slug: 'redis' },
        ],
      },
      {
        number: 'Phase 5',
        title: 'Low-Level Design & Clean Architecture',
        description: 'SOLID principles, design patterns (Strategy, Observer, Decorator, Factory), and domain-driven design.',
        courseLinks: [
          { name: 'Low-Level Design (LLD)', slug: 'lld' },
        ],
      },
      {
        number: 'Phase 6',
        title: 'High-Level System Design & Microservices',
        description: 'Rate limiting, message queues, API gateways, CQRS, distributed tracing, and fault-tolerant cloud patterns.',
        courseLinks: [
          { name: 'High-Level Design (HLD)', slug: 'hld' },
          { name: 'Microservices & Cloud Patterns', slug: 'microservices-and-cloud' },
        ],
      },
      {
        number: 'Phase 7',
        title: 'Cloud, Payment Gateways & Production Operations',
        description: 'Deploying with Docker, managing AWS infrastructure, and processing enterprise multi-provider payment systems.',
        courseLinks: [
          { name: 'Payment Gateways & Subscriptions', slug: 'paymentgateways' },
          { name: 'Amazon Web Services (AWS)', slug: 'aws' },
          { name: 'Docker Containerization', slug: 'docker' },
        ],
      },
    ],
  },
  {
    id: 'ai-engineer',
    title: 'AI Engineer',
    badge: 'Foundation Models & Agents',
    tagline: 'Harness the 7 Pillars of AI Engineering: from numerical optimization and neural anatomy to production RAG and multi-agent state machines.',
    icon: <Brain className="h-4 w-4 text-purple-400" />,
    phases: [
      {
        number: 'Pillar 1-3',
        title: 'Machine Learning & Deep Learning Foundations',
        description: 'Vector spaces, calculus & gradient descent, scikit-learn algorithms, and PyTorch deep neural networks.',
        courseLinks: [
          { name: 'Machine Learning & Deep Learning', slug: 'machinelearning' },
        ],
      },
      {
        number: 'Pillar 4',
        title: 'Transformers & Foundation Models',
        description: 'Self-attention mechanisms, multi-head attention, positional embeddings, context windows, and token economics.',
        courseLinks: [
          { name: 'Generative AI & LLM Systems', slug: 'genai' },
        ],
      },
      {
        number: 'Pillar 5',
        title: 'Advanced RAG & Vector Retrieval',
        description: 'Parent-document chunking, hybrid BM25 + dense vector search, reranking with Cohere, and pgvector/Pinecone indexes.',
        courseLinks: [
          { name: 'Production RAG Architecture', slug: 'production-rag' },
          { name: 'Retrieval-Augmented Generation (RAG)', slug: 'rag' },
          { name: 'LangChain Orchestration', slug: 'langchain' },
        ],
      },
      {
        number: 'Pillar 6',
        title: 'Agentic Architectures & Multi-Agent Loops',
        description: 'Cyclical state graphs, human-in-the-loop checkpoints, Model Context Protocol (MCP) integrations, and multi-agent coordination.',
        courseLinks: [
          { name: 'LangGraph State Machines', slug: 'langgraph' },
          { name: 'Model Context Protocol (MCP)', slug: 'mcp' },
        ],
      },
      {
        number: 'Pillar 7',
        title: 'High-Throughput Serving & LLMOps Evaluation',
        description: 'Token streaming, vLLM continuous batching, RAG evaluation triads (Ragas), and automated CI/CD scoring protocols.',
        courseLinks: [
          { name: 'Generative AI & LLM Systems', slug: 'genai' },
        ],
      },
    ],
  },
  {
    id: 'cloud-devops',
    title: 'Cloud & DevOps Engineer',
    badge: 'Infrastructure as Code & SRE',
    tagline: 'Automate zero-downtime deployments, codify immutable cloud infrastructure with Terraform, and operate elastic Kubernetes clusters.',
    icon: <Cloud className="h-4 w-4 text-sky-400" />,
    phases: [
      {
        number: 'Phase 1',
        title: 'Linux Internals & Shell Automation',
        description: 'Bash scripting, system call auditing, IPC, cron automation, process debugging, and log processing pipelines.',
        courseLinks: [
          { name: 'Operating Systems', slug: 'operatingsystems' },
          { name: 'Shell Scripting', slug: 'shellscripting' },
        ],
      },
      {
        number: 'Phase 2',
        title: 'Networking & Transport Security',
        description: 'Subnetting, CIDR, DNS records, TLS 1.3 handshakes, reverse proxies, and Layer 4/7 load balancers.',
        courseLinks: [
          { name: 'Computer Networking', slug: 'networking' },
        ],
      },
      {
        number: 'Phase 3',
        title: 'Version Control & Continuous Delivery',
        description: 'Git DAG plumbing, rebasing strategies, mono-repo workflows, and automated GitHub Actions CI/CD pipelines.',
        courseLinks: [
          { name: 'Git Architecture & Plumbing', slug: 'git' },
          { name: 'GitHub Actions CI/CD', slug: 'githubactions' },
        ],
      },
      {
        number: 'Phase 4',
        title: 'Containerization with Docker',
        description: 'Multi-stage builds, rootless containers, Docker Compose network bridges, volume caching, and container security.',
        courseLinks: [
          { name: 'Docker Containerization', slug: 'docker' },
        ],
      },
      {
        number: 'Phase 5',
        title: 'Cloud Infrastructure with AWS',
        description: 'VPC peering, IAM least privilege, ECS Fargate clusters, S3 durability, and disaster recovery strategies.',
        courseLinks: [
          { name: 'Amazon Web Services (AWS)', slug: 'aws' },
          { name: 'AWS Local Development', slug: 'aws-local' },
        ],
      },
      {
        number: 'Phase 6',
        title: 'Infrastructure as Code (IaC) with Terraform',
        description: 'Declarative HCL, state management, remote backends with S3/DynamoDB locks, modular architectures, and drift detection.',
        courseLinks: [
          { name: 'Terraform Infrastructure as Code', slug: 'terraform' },
        ],
      },
      {
        number: 'Phase 7',
        title: 'Container Orchestration with Kubernetes',
        description: 'Pods, Deployments, StatefulSets, Ingress controllers, Helm chart packaging, and high-availability production clusters.',
        courseLinks: [
          { name: 'Kubernetes Production Orchestration', slug: 'kubernetes' },
        ],
      },
    ],
  },
];

export default function RoadmapsPage() {
  const [activeTab, setActiveTab] = useState<string>('full-stack');
  const activeTrack = CAREER_TRACKS.find((t) => t.id === activeTab) || CAREER_TRACKS[0];

  return (
    <div className="min-h-screen bg-[#090b10] text-slate-100 pb-20">
      {/* 1. ENTERPRISE HEADER */}
      <PageHeader
        breadcrumbs={[
          { label: 'Platform', href: '/' },
          { label: 'Roadmaps' },
          { label: activeTrack.title }
        ]}
        badge={
          <Badge variant="primary" dot>
            Career Engineering Blueprints
          </Badge>
        }
        title="Career Roadmaps & Learning Milestones"
        description="Progressive, highly structured engineering pathways modeled after senior industry roles. Sequence core computer science foundations, microservices, and high-scale production operations."
      >
        {/* Track Selection Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pt-6 border-t border-white/[0.06] mt-6 scrollbar-none">
          {CAREER_TRACKS.map((track) => {
            const isActive = activeTab === track.id;
            return (
              <button
                key={track.id}
                onClick={() => setActiveTab(track.id)}
                className={`relative whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors focus:outline-none cursor-pointer flex items-center gap-2 ${
                  isActive
                    ? 'text-sky-300 font-semibold'
                    : 'bg-[#0f131c] text-slate-400 hover:text-white hover:bg-[#141a26] border border-white/[0.06]'
                }`}
              >
                {isActive && (
                  <motion.div
                    layoutId="roadmaps-tab-active"
                    className="absolute inset-0 rounded-md bg-sky-500/15 border border-sky-500/30"
                    transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                  />
                )}
                <span className="relative z-10 flex items-center gap-2">
                  {track.icon}
                  {track.title}
                </span>
              </button>
            );
          })}
        </div>
      </PageHeader>

      {/* 2. SELECTED CAREER TRACK CONTENT */}
      <main className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 mt-8">
        {/* Track Overview Card */}
        <div className="rounded-xl border border-white/[0.08] bg-[#0f131c] p-6 mb-8">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-white/[0.06]">
            <div>
              <Badge variant="primary" className="mb-2">
                {activeTrack.badge}
              </Badge>
              <h2 className="text-xl font-bold text-white tracking-tight">{activeTrack.title} Pathway</h2>
            </div>
            <Badge variant="neutral">
              {activeTrack.phases.length} Sequential Milestones
            </Badge>
          </div>
          <p className="mt-3 text-xs sm:text-sm text-slate-300 leading-relaxed">
            {activeTrack.tagline}
          </p>
        </div>

        {/* Timeline Sequence */}
        <div className="relative pl-6 sm:pl-8 border-l border-white/[0.1] space-y-6">
          {activeTrack.phases.map((phase, idx) => (
            <div key={idx} className="relative group">
              {/* Timeline Marker Dot */}
              <div className="absolute -left-[31px] sm:-left-[39px] top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#090b10] border border-sky-400 text-[10px] font-mono font-bold text-sky-400">
                {idx + 1}
              </div>

              {/* Milestone Card */}
              <div className="rounded-xl border border-white/[0.08] bg-[#0f131c] p-5 hover:border-sky-500/30 hover:bg-[#141a26] transition-all">
                <span className="text-[11px] font-mono font-semibold uppercase tracking-wider text-sky-400 block mb-1">
                  {phase.number}
                </span>

                <h3 className="text-base font-semibold text-white group-hover:text-sky-300 transition-colors">
                  {phase.title}
                </h3>

                <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
                  {phase.description}
                </p>

                {/* Direct Course Links */}
                <div className="mt-4 pt-3 border-t border-white/[0.06]">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 mb-2 font-semibold">
                    Core Technical Curricula:
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {phase.courseLinks.map((course, cIdx) => (
                      <Link
                        key={cIdx}
                        href={`/courses/${course.slug}`}
                        className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#141a26] hover:bg-[#1a2232] px-2.5 py-1 text-xs font-medium text-slate-300 hover:border-sky-500/30 hover:text-white transition-colors"
                      >
                        <CheckCircle2 className="h-3 w-3 text-sky-400" />
                        <span>{course.name}</span>
                        <ArrowRight className="h-3 w-3 text-slate-500" />
                      </Link>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
