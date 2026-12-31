---
title: "Building a Homelab for Infrastructure, Cybersecurity, and AI Engineering"
description: "An introduction to my homelab, its architecture, technology choices, and roadmap for infrastructure, cybersecurity, and AI engineering."
draft: true
tags: [homelab, infrastructure, cybersecurity, ai]
project: homelab
# pubDate: "YYYY-MM-DD"  # Set the actual publication date when approved.
---

<figure class="article-photo--portrait">

![Homelab rack containing UniFi networking equipment, a Raspberry Pi, two Lenovo ThinkCentre mini PCs, and a QNAP NAS.](./homelab-rack.webp)

<figcaption>My homelab rack with networking, compute, and storage hardware.</figcaption>
</figure>

## 1. Introduction

My name is Nick Mast, and I recently graduated from the University of Wisconsin-Madison with a degree in Computer Engineering. During my college years, I gained experience as an IT support specialist, software engineer, and cybersecurity consultant. These four years, combined with my experiences across different roles, allowed me to explore a variety of specialties and career paths in the technology and engineering fields. Through those experiences, I have narrowed down what I am most passionate about, and I plan to use this blog to document what I learn as I continue exploring those interests.

My professors always told me the best way to learn is by doing. Therefore, I recently began building my own homelab. This homelab will help me develop my expertise in the three primary areas I am interested in:

1. **Infrastructure engineering:** Virtualization, networking, infrastructure as code (IaC), Kubernetes, cloud, and automation.
2. **Cybersecurity engineering:** Network segmentation, identity management, detection engineering, monitoring, and infrastructure hardening.
3. **AI engineering:** Agent infrastructure, model deployment, secure AI workloads, and AI observability.

<figure class="article-diagram">
<div class="diagram-light">

![Three overlapping engineering disciplines: infrastructure, cybersecurity and AI, with secure AI infrastructure at their intersection.](./01-engineering-disciplines-light.svg)

</div>
<div class="diagram-dark">

![Three overlapping engineering disciplines: infrastructure, cybersecurity and AI, with secure AI infrastructure at their intersection.](./01-engineering-disciplines-dark.svg)

</div>
<figcaption>The intersection of infrastructure, cybersecurity, and AI engineering.</figcaption>
</figure>

One important thing to note is how interconnected these three disciplines are. For example, if I want to deploy an AI agent in my homelab, I need infrastructure to run it, a way to automate its deployment, security controls to limit what it can access, and a way to monitor what it is doing. A single project like this gives me the opportunity to work across all three disciplines.

I plan to use my homelab to expand and improve my knowledge in these areas. While I enjoy self-hosting applications, I want to create an environment that goes beyond that. I want to learn how to automate infrastructure, deploy and secure AI agents, recover from infrastructure failures, and understand what is happening across my systems.

Aside from documenting and discussing this project here on nickmast.dev, I also have a [public GitHub repository](https://github.com/Nick-NetwrkDef/Homelab) that includes documentation, examples, code, and scripts explaining the design decisions I made, why I made them, and how you can reproduce them.

## 2. Architecture

I currently have the base environment built and established:

<figure class="article-diagram">
<div class="diagram-light">

![The internet connects through a UniFi gateway and managed switch to three Proxmox hosts, a NAS and Raspberry Pi; Proxmox Backup Server runs as a VM on the desktop.](./02-physical-topology-light.svg)

</div>
<div class="diagram-dark">

![The internet connects through a UniFi gateway and managed switch to three Proxmox hosts, a NAS and Raspberry Pi; Proxmox Backup Server runs as a VM on the desktop.](./02-physical-topology-dark.svg)

</div>
<figcaption>Current physical and logical homelab topology.</figcaption>
</figure>

I have a UniFi Cloud Gateway Ultra as my router and use UniFi OS and UniFi Network to manage my routing, firewall, VLANs, DNS, and other network configurations. From there, I have a managed UniFi Switch Ultra that connects to my Proxmox nodes, NAS, Raspberry Pi, and anything else I might want or need to connect.

I use VLANs to separate different parts of my homelab, including infrastructure management, storage, services, cluster communications, and future security lab environments. This allows me to control which systems can communicate with one another rather than having everything on a single network.

<figure>

![Rack-mounted UniFi Cloud Gateway Ultra, Switch Ultra, Ethernet patch panel, and Raspberry Pi.](./unifi-networking.webp)

<figcaption>My UniFi networking equipment, patch panel, and Raspberry Pi.</figcaption>
</figure>

For my three Proxmox hosts, I have a custom-built desktop PC and two Lenovo ThinkCentre M75qs. I decided to build a three-node cluster rather than run everything on a single host because I wanted to learn more about distributed infrastructure, clustering, quorum, and managing workloads across multiple physical machines.

<figure>

![Two Lenovo ThinkCentre M75q mini PCs mounted on separate rack shelves.](./thinkcentre-nodes.webp)

<figcaption>The two ThinkCentres that make up part of my three-node Proxmox cluster.</figcaption>
</figure>

For my NAS, I use a QNAP TS-264 two-bay NAS with two 1 TB HDDs configured in RAID 1. I also have a Raspberry Pi 4B that is currently running n8n, although I plan to migrate that workload once I get K3s up and running.

<figure>

![QNAP two-bay NAS installed on the bottom shelf of the homelab rack.](./qnap-nas.webp)

<figcaption>My QNAP TS-264 NAS.</figcaption>
</figure>

One design decision I made was to keep my virtual machine and container disks on the local SSDs of each Proxmox host rather than use the NAS for active guest storage. The NAS is primarily used for shared files, ISO images, container templates, and configuration backups.

I also run Proxmox Backup Server to back up my virtual machines and containers. While my three-node cluster can maintain quorum if one host goes offline, that does not mean the workloads on that host will automatically fail over to another machine. If I lose a host, I need to restore or rebuild its workloads.

<figure class="article-diagram">
<div class="diagram-light">

![Proxmox guests use local SSDs; the NAS provides shared files and media, PBS sends guest backups to Wasabi, and configuration copies follow a separate backup path.](./03-storage-and-recovery-light.svg)

</div>
<div class="diagram-dark">

![Proxmox guests use local SSDs; the NAS provides shared files and media, PBS sends guest backups to Wasabi, and configuration copies follow a separate backup path.](./03-storage-and-recovery-dark.svg)

</div>
<figcaption>Local storage, backup, and recovery architecture.</figcaption>
</figure>

<!-- TODO: Sanitized screenshot of the Proxmox three-node cluster. Suggested file: proxmox-cluster.webp. Add after reviewing the image for public release. -->

I will go into more detail on these architectural decisions in future articles.

## 3. Technology selection

Below is a list of the major technologies I have chosen and the roles they play or will play in my homelab:

| Technology            | Purpose                                     |
| --------------------- | ------------------------------------------- |
| Proxmox VE            | Virtualization and compute management       |
| Proxmox Backup Server | Backup and recovery                         |
| UniFi                 | Network management and segmentation         |
| Tailscale             | Secure remote connectivity                  |
| OpenTofu              | Infrastructure provisioning                 |
| Cloud-init            | Initial virtual machine configuration       |
| Ansible               | Configuration management and automation     |
| GitHub Actions        | Infrastructure CI/CD                        |
| K3s                   | Container orchestration                     |
| Cilium                | Kubernetes networking and security          |
| AWS                   | Cloud infrastructure and hybrid engineering |
| Wasabi                | Off-site backup storage                     |
| Cloudflare            | Website deployment and edge services        |

<figure class="article-diagram">
<div class="diagram-light">

![Technologies grouped by network and access, compute and recovery, provisioning and automation, planned workload platform, and external services.](./04-technology-stack-light.svg)

</div>
<div class="diagram-dark">

![Technologies grouped by network and access, compute and recovery, provisioning and automation, planned workload platform, and external services.](./04-technology-stack-dark.svg)

</div>
<figcaption>The current and planned homelab technology stack.</figcaption>
</figure>

Something I have learned while building out my homelab is that many of these technologies accomplish different parts of the same process. For example, I plan to use OpenTofu to provision new virtual machines in Proxmox, cloud-init to perform their initial configuration, and Ansible to configure their operating systems and services. GitHub Actions will eventually help automate and manage changes to this infrastructure.

<figure class="article-diagram">
<div class="diagram-light">

![Planned provisioning workflow from GitHub code review to OpenTofu plan, operator approval, Proxmox provisioning, cloud-init, Ansible and verification; plan and apply use AWS state storage.](./05-provisioning-workflow-light.svg)

</div>
<div class="diagram-dark">

![Planned provisioning workflow from GitHub code review to OpenTofu plan, operator approval, Proxmox provisioning, cloud-init, Ansible and verification; plan and apply use AWS state storage.](./05-provisioning-workflow-dark.svg)

</div>
<figcaption>Planned infrastructure provisioning and configuration workflow.</figcaption>
</figure>

As much as I would love my homelab to be completely local and independent of the cloud, that is just not realistic for everything I want to accomplish. In the event that something crucial breaks, there is an extended power outage, or a disaster occurs, I want to have off-site storage and recovery mechanisms that allow me to rebuild part or all of the lab.

Cloud engineering is also an important part of modern infrastructure engineering and something I plan to learn through this project. Therefore, there are some aspects of my homelab that rely on external cloud services.

I use Wasabi for off-site backups, AWS for infrastructure state storage and encryption as well as future cloud engineering projects, and Cloudflare for deploying and hosting this website.

<figure class="article-diagram">
<div class="diagram-light">

![The homelab uses AWS for infrastructure state and encryption and Wasabi for off-site backups; GitHub and Cloudflare independently deploy and serve the public site.](./06-hybrid-infrastructure-light.svg)

</div>
<div class="diagram-dark">

![The homelab uses AWS for infrastructure state and encryption and Wasabi for off-site backups; GitHub and Cloudflare independently deploy and serve the public site.](./06-hybrid-infrastructure-dark.svg)

</div>
<figcaption>Hybrid infrastructure and the roles of external cloud services.</figcaption>
</figure>

## 4. Implementation roadmap

<figure class="article-diagram">
<div class="diagram-light">

![Seven phases: physical and network infrastructure, Proxmox cluster, and cluster security and management complete; infrastructure provisioning and automation in progress; Kubernetes, workload security, and applications and AI workloads planned.](./07-implementation-roadmap-light.svg)

</div>
<div class="diagram-dark">

![Seven phases: physical and network infrastructure, Proxmox cluster, and cluster security and management complete; infrastructure provisioning and automation in progress; Kubernetes, workload security, and applications and AI workloads planned.](./07-implementation-roadmap-dark.svg)

</div>
<figcaption>Homelab implementation roadmap and current progress.</figcaption>
</figure>

| Phase | Focus                                      | Status      |
| ----- | ------------------------------------------ | ----------- |
| 1     | Physical and network infrastructure        | Complete    |
| 2     | Proxmox cluster                            | Complete    |
| 3     | Cluster security and management            | Complete    |
| 4     | Infrastructure provisioning and automation | In progress |
| 5     | Kubernetes                                 | Planned     |
| 6     | Workload security                          | Planned     |
| 7     | Applications and AI workloads              | Planned     |

This roadmap is a very high-level outline of what I currently have planned for the homelab buildout. As mentioned, I have already set up the network and physical infrastructure, built the Proxmox cluster, and implemented security and management controls for the cluster. I am currently working on infrastructure automation using tools such as OpenTofu, cloud-init, and Ansible.

The reason I am approaching the project in phases is that I want to have a secure and reliable infrastructure foundation before I begin deploying more complex applications and services on top of it. I also want to understand the technologies I am implementing rather than simply get everything up and running as quickly as possible.

This does not mean I won't take slight detours. For example, after I learn and get OpenTofu set up, I plan on spending a couple of weeks redoing my personal AI workflow.

I want to build my own "AI brain," where my projects, memory, storage, tools, and agent harnesses are provider-agnostic and run on infrastructure I control. I would still be able to use models from providers such as OpenAI and Anthropic, but I would have more control over the systems surrounding those models and would be less dependent on any individual provider's platform.

## 5. Long-term vision

I ultimately want this homelab to become a reproducible hybrid infrastructure platform that I can use to deploy and secure AI systems, experiment with cybersecurity ideas and tools, practice infrastructure and security engineering, and continue learning with whatever technical ideas I dream up.

To me, part of having a successful homelab means being able to answer questions like:

- If one of my machines fails, can I recover or rebuild its workloads?
- If I want to experiment with a new application or technology, can I quickly provision a secure environment for it?
- Can I deploy AI agents without giving them unrestricted access to my infrastructure?
- Can I detect, investigate, and respond to security events within my own environment?

I also want to document the decisions I make, the problems I encounter, and what I learn along the way. Part of the reason I am maintaining a public GitHub repository alongside this blog is so that others can understand and learn from the process, including the things that don't go as planned.

<figure class="article-diagram">
<div class="diagram-light">

![Future-state architecture with the existing Proxmox foundation, in-progress infrastructure provisioning, planned K3s workloads and standalone guests, observability, security, AI workloads, and cloud integration.](./08-future-state-architecture-light.svg)

</div>
<div class="diagram-dark">

![Future-state architecture with the existing Proxmox foundation, in-progress infrastructure provisioning, planned K3s workloads and standalone guests, observability, security, AI workloads, and cloud integration.](./08-future-state-architecture-dark.svg)

</div>
<figcaption>High-level future-state homelab architecture.</figcaption>
</figure>

## 6. Conclusion

While I would like to follow some sort of structure for posting these articles, I easily get sidetracked with side projects and little experiments that I might also write about and post.

However, I am currently learning OpenTofu, so I expect my next article to cover my OpenTofu journey, what I have learned, and how I implemented the technology in my homelab.

If you want to follow the project or explore some of the implementations yourself, you can find everything in my [public Homelab GitHub repository](https://github.com/Nick-NetwrkDef/Homelab).

Feel free to reach out to me via [X](https://x.com/NICKLM78) if you want to connect!
