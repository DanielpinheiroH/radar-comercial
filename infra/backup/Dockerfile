FROM postgres:16-alpine
RUN apk add --no-cache age python3 rsync openssh-client tzdata && mkdir -p /backups /opt/radar && chown postgres:postgres /backups
COPY scripts/backup.sh scripts/restore.sh scripts/backup-loop.sh scripts/retention.py /opt/radar/
RUN chmod 755 /opt/radar/*.sh
USER postgres
ENV BACKUP_DIR=/backups
ENTRYPOINT ["/opt/radar/backup-loop.sh"]
