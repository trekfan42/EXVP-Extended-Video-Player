import grandiose from 'grandiose';
console.log('Grandiose version:', grandiose.version);
grandiose.find().then(sources => {
    console.log('NDI Sources:', sources);
    process.exit(0);
}).catch(err => {
    console.error('Error:', err);
    process.exit(1);
});
