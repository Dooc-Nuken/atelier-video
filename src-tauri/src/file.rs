//! File de tâches : un nombre fixe de threads, les tâches en trop attendent sans en créer.
use std::sync::{mpsc, Arc, Mutex};

type Tache = Box<dyn FnOnce() + Send>;

pub struct File {
    envoi: mpsc::Sender<Tache>,
}

impl File {
    pub fn new(n: usize) -> Self {
        let (envoi, reception) = mpsc::channel::<Tache>();
        let reception = Arc::new(Mutex::new(reception));
        for _ in 0..n {
            let reception = Arc::clone(&reception);
            std::thread::spawn(move || loop {
                // Le verrou est rendu avant de lancer la tâche.
                let Ok(Ok(tache)) = reception.lock().map(|r| r.recv()) else { break };
                let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(tache));
            });
        }
        Self { envoi }
    }

    pub fn lance(&self, tache: impl FnOnce() + Send + 'static) {
        let _ = self.envoi.send(Box::new(tache));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn troisieme_tache_attend_une_place() {
        let file = File::new(2);
        let (demarre, recu) = mpsc::channel();
        let mut liberations = Vec::new();
        let (fini, fin) = mpsc::channel();
        for i in 0..2 {
            let demarre = demarre.clone();
            let (libere, attente) = mpsc::channel();
            liberations.push(libere);
            file.lance(move || { demarre.send(i).unwrap(); attente.recv().unwrap(); });
        }
        recu.recv().unwrap(); recu.recv().unwrap();
        let demarre3 = demarre.clone();
        file.lance(move || { demarre3.send(3).unwrap(); fini.send(()).unwrap(); });
        assert!(recu.recv_timeout(Duration::from_millis(300)).is_err(), "troisième tâche démarrée sans place");
        liberations[0].send(()).unwrap();
        assert_eq!(recu.recv().unwrap(), 3);
        assert!(fin.recv().is_ok());
        liberations[1].send(()).unwrap();
    }

    #[test]
    fn une_panique_ne_tue_pas_un_fil() {
        let file = File::new(1);
        let (envoi, recu) = mpsc::channel();
        file.lance(|| panic!("essai"));
        file.lance(move || envoi.send(()).unwrap());
        assert!(recu.recv().is_ok());
    }
}
