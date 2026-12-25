"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"

import { TechnicianShell } from "@/components/technician-shell"
import { ServiceForm } from "@/components/service-form"
import { useToast } from "@/components/toast"

function AddServiceInner() {
  const router = useRouter()
  const toast = useToast()

  function handleSaved() {
    toast.success("Service submitted for admin approval.")
    router.push("/dashboard/technician/my-services")
  }

  return (
    <>
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link href="/dashboard/technician">Dashboard</Link>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-current">Add service</span>
      </nav>

      <div className="page-head">
        <div>
          <p className="section-eyebrow">Technician dashboard</p>
          <h1>Add service</h1>
          <p className="page-sub">
            Create a new repair listing. Every new service starts as{" "}
            <strong>Pending review</strong> and goes live after an admin approves it.
          </p>
        </div>
        <Link href="/dashboard/technician/my-services" className="btn-ghost">
          Back to my services
        </Link>
      </div>

      <section className="form-panel">
        <ServiceForm
          variant="page"
          cancelLabel="Cancel"
          onCancel={() => router.push("/dashboard/technician/my-services")}
          onSaved={handleSaved}
        />
      </section>
    </>
  )
}

export default function TechnicianAddServicePage() {
  return (
    <TechnicianShell>
      <AddServiceInner />
    </TechnicianShell>
  )
}
