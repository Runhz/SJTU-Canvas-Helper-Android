//! IPv4-first DNS resolution for reqwest.
//!
//! Campus hosts (e.g. oc.sjtu.edu.cn) publish both IPv4 and IPv6 A/AAAA records.
//! On many Android/Wi-Fi links the IPv6 route black-holes TCP SYN packets, and
//! reqwest 0.11 defaults to no connect timeout and no 300ms IPv4 fallback, so a
//! single request stalls for ~127s and trips the app's outer request timeout.
//! Sorting resolved addresses IPv4-first (keeping IPv6 as fallback so pure-IPv6
//! networks still work) plus an explicit connect timeout fixes this generically.

use std::net::{SocketAddr, ToSocketAddrs};

use hyper::client::connect::dns::Name;
use reqwest::dns::{Addrs, Resolve, Resolving};

pub struct Ipv4PreferredResolver;

fn ipv4_first(addrs: Vec<SocketAddr>) -> Vec<SocketAddr> {
    let (mut v4, v6): (Vec<_>, Vec<_>) = addrs.into_iter().partition(|a| a.is_ipv4());
    let mut out = Vec::new();
    out.append(&mut v4);
    for a in v6 {
        if !out.contains(&a) {
            out.push(a);
        }
    }
    out
}

impl Resolve for Ipv4PreferredResolver {
    fn resolve(&self, name: Name) -> Resolving {
        let host = name.as_str().to_string();
        Box::pin(async move {
            let looked_up = tokio::net::lookup_host((host.as_str(), 0)).await;
            match looked_up {
                Ok(iter) => {
                    let sorted = ipv4_first(iter.collect());
                    if sorted.is_empty() {
                        Err(Box::new(std::io::Error::new(
                            std::io::ErrorKind::NotFound,
                            "DNS returned no addresses",
                        )) as Box<dyn std::error::Error + Send + Sync>)
                    } else {
                        let addrs: Addrs = Box::new(sorted.into_iter());
                        Ok(addrs)
                    }
                }
                Err(err) => Err(Box::new(err) as Box<dyn std::error::Error + Send + Sync>),
            }
        })
    }
}

/// Synchronous helper for builders created outside an async context.
pub fn resolve_ipv4_addrs(host: &str) -> Vec<SocketAddr> {
    (host, 443)
        .to_socket_addrs()
        .map(|it| ipv4_first(it.collect()))
        .unwrap_or_default()
        .into_iter()
        .filter(|a| a.is_ipv4())
        .collect()
}

pub fn build_campus_http_client(jar: std::sync::Arc<reqwest::cookie::Jar>) -> reqwest::Client {
    build_campus_http_client_inner(Some(jar))
}

pub fn build_shared_http_client() -> reqwest::Client {
    build_campus_http_client_inner(None)
}

fn build_campus_http_client_inner(jar: Option<std::sync::Arc<reqwest::cookie::Jar>>) -> reqwest::Client {
    let mut builder = reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Mobile Safari/537.36")
        .dns_resolver(std::sync::Arc::new(Ipv4PreferredResolver))
        .connect_timeout(std::time::Duration::from_secs(8))
        .pool_idle_timeout(std::time::Duration::from_secs(90))
        .pool_max_idle_per_host(16)
        .tcp_keepalive(std::time::Duration::from_secs(30));
    if let Some(jar) = jar {
        builder = builder.cookie_provider(jar);
    }
    builder
        .build()
        .expect("valid campus HTTP client configuration")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sorts_ipv4_before_ipv6_without_dropping_ipv6() {
        let raw: Vec<SocketAddr> = vec![
            "[2001:db8::1]:443".parse().unwrap(),
            "202.120.35.130:443".parse().unwrap(),
            "[2001:db8::2]:443".parse().unwrap(),
        ];
        let sorted = ipv4_first(raw);
        assert!(sorted[0].is_ipv4());
        assert_eq!(sorted.len(), 3);
        assert!(sorted[1].is_ipv6() && sorted[2].is_ipv6());
    }
}
