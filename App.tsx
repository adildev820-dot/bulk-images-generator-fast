
import React, { useState, useCallback, useEffect } from 'react';
import JSZip from 'jszip'; // Import JSZip
import {
  generateImage,
  generateFallbackImage,
  enhancePrompt, // Import new enhancePrompt function
} from './services/geminiService';
import PromptsFileInput from './components/PromptsFileInput';
import ImageDisplay from './components/ImageDisplay';
import LoadingSpinner from './components/LoadingSpinner';
import ScriptInput from './components/ScriptInput';
import SinglePromptInput from './components/SinglePromptInput';
import StyleSelector from './components/StyleSelector';
import InputModeToggle from './components/InputModeToggle';
import AspectRatioSelector from './components/AspectRatioSelector';
import ImageQualitySelector from './components/ImageQualitySelector';
import ImageCountSelector from './components/ImageCountSelector';
import ImagePreviewModal from './components/ImagePreviewModal';
import BatchNamingSelector from './components/BatchNamingSelector';
import PromptEnhancerToggle from './components/PromptEnhancerToggle'; // Import new component
import { GeneratedImage, ImageSource, ImageGenerationRequest, VisualStyle, AspectRatio, ImageQuality, BatchNamingOption } from './types';

// Define the maximum number of concurrent image generation requests
const MAX_CONCURRENT_GENERATIONS = 5;

function App() {
  const [contentInputMode, setContentInputMode] = useState<'file' | 'script' | 'single'>('file');
  const [filePrompts, setFilePrompts] = useState<string[]>([]);
  const [scriptText, setScriptText] = useState<string>('');
  const [singlePromptText, setSinglePromptText] = useState<string>('');
  const [selectedStyle, setSelectedStyle] = useState<string>('');
  const [selectedAspectRatio, setSelectedAspectRatio] = useState<AspectRatio>(AspectRatio.ASPECT_RATIO_16_9);
  const [selectedImageQuality, setSelectedImageQuality] = useState<ImageQuality>(ImageQuality.STANDARD);
  const [imagesPerPrompt, setImagesPerPrompt] = useState<number>(1);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isDownloadingZip, setIsDownloadingZip] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [imageRequests, setImageRequests] = useState<ImageGenerationRequest[]>([]);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [selectedImageRequestIds, setSelectedImageRequestIds] = useState<string[]>([]);
  const [previewImage, setPreviewImage] = useState<GeneratedImage | null>(null);
  const [batchNamingPreference, setBatchNamingPreference] = useState<BatchNamingOption>(BatchNamingOption.TIMESTAMP);
  const [isPromptEnhancingEnabled, setIsPromptEnhancingEnabled] = useState<boolean>(false); // New state for prompt enhancement
  const [isEnhancingPrompts, setIsEnhancingPrompts] = useState<boolean>(false); // NEW: State for tracking prompt enhancement phase
  const [loadingMessage, setLoadingMessage] = useState<string>('Generating...'); // New state for dynamic loading message
  const [fileInputDisplayLabel, setFileInputDisplayLabel] = useState<string | null>(null); // New state for file input display


  // Effect to clear results if prompts are cleared manually or mode changes
  useEffect(() => {
    // Clear results if no prompts/script/single prompt and not loading, but images exist
    const hasNoInput = (contentInputMode === 'file' && filePrompts.length === 0) ||
                       (contentInputMode === 'script' && scriptText.trim() === '') ||
                       (contentInputMode === 'single' && singlePromptText.trim() === '');

    if (hasNoInput && !isLoading && imageRequests.length > 0) {
      // Clear any active intervals before clearing image requests
      imageRequests.forEach(req => {
        if (req.intervalId) {
          window.clearInterval(req.intervalId);
        }
      });
      setImageRequests([]); // Clear results if no prompts/script
      setSelectedImageRequestIds([]); // Clear selection too
    }
  }, [filePrompts, scriptText, singlePromptText, isLoading, imageRequests, contentInputMode]);

  // Effect for cleaning up intervals on component unmount or when imageRequests array is explicitly replaced
  useEffect(() => {
    return () => {
      imageRequests.forEach(req => {
        if (req.intervalId) {
          window.clearInterval(req.intervalId);
        }
      });
    };
  }, [imageRequests]);


  const parseScriptToPrompts = useCallback((script: string): string[] => {
    // Refined sentence splitting regex to handle ellipses and common title abbreviations
    // Splits by periods, question marks, exclamation points, followed by space, and filters out empty strings
    // (?<!\.\.) - Negative lookbehind: Don't split if a period is preceded by another period (handles ellipses like "...")
    // (?<!\b(?:Mr|Mrs|Ms|Dr|Sr|Jr)\.) - Negative lookbehind: Don't split if a period is preceded by common abbreviations
    // [.!?] - Matches the actual sentence-ending punctuation
    // \s* - Matches zero or more whitespace characters after the punctuation
    return script.split(/(?<!\.\.)(?<!\b(?:Mr|Mrs|Ms|Dr|Sr|Jr)\.)[.!?]\s*/g).map(s => s.trim()).filter(s => s.length > 0);
  }, []);

  const processSingleImageRequest = useCallback(async (requestToProcess: ImageGenerationRequest) => {
    const requestId = requestToProcess.id;
    const prompt = requestToProcess.prompt;
    let result: { base64Data: string, source: ImageSource, generationTimeMs: number } | null = null;
    let currentStatus: ImageGenerationRequest['status'] = 'failed';
    let errorMessage: string | undefined;

    // Immediately set status to generating_primary and start the timer/progress
    setImageRequests((prev) =>
      prev.map((req) => {
        if (req.id === requestId) {
          // Clear any existing interval if this is a retry/regenerate
          if (req.intervalId) {
            window.clearInterval(req.intervalId);
          }
          const interval = window.setInterval(() => {
            setImageRequests(currentPrev =>
              currentPrev.map(r => {
                if (r.id === requestId) {
                  const newTime = (r.currentGenerationTimeMs || 0) + 100; // Increment by 100ms
                  let newProgress = r.progress || 0;

                  // Simulate progress based on status for better feedback
                  if (r.status === 'generating_primary') {
                    newProgress = Math.min(newProgress + 0.5, 60); // Primary generation: faster initial ramp
                  } else if (r.status === 'generating_fallback') {
                    newProgress = Math.min(newProgress + 1, 95); // Fallback generation: faster initial ramp
                  } else if (r.status === 'pending') {
                    newProgress = Math.min(newProgress + 0.1, 10); // Small progress for pending
                  }

                  return { ...r, currentGenerationTimeMs: newTime, progress: newProgress };
                }
                return r;
              })
            );
          }, 100); // Update every 100ms

          return {
            ...requestToProcess, // Use the passed requestToProcess (which might be a retry)
            status: 'generating_primary',
            imageResult: undefined,
            errorMessage: undefined,
            currentGenerationTimeMs: 0,
            intervalId: interval, // Store the interval ID
            progress: 15, // Initial progress for primary generation
          };
        }
        return req;
      })
    );

    try {
      // Use aspect ratio and quality from the request object for primary model
      result = await generateImage(prompt, requestToProcess.style, requestToProcess.aspectRatio, requestToProcess.quality);
      if (result) {
        currentStatus = 'success';
      } else {
        // Primary failed, update status and progress, then attempt fallback
        setImageRequests((prev) =>
          prev.map((req) => {
            if (req.id === requestId) {
              const currentProgress = req.progress || 0;
              return { ...req, status: 'generating_fallback', errorMessage: 'Primary generation failed, attempting fallback.', progress: Math.max(currentProgress, 65) }; // Progress jump for fallback
            }
            return req;
          })
        );
        // Fallback model does not use aspect ratio or quality, as per API guidelines
        result = await generateFallbackImage(prompt, requestToProcess.style);
        if (result) {
          currentStatus = 'success';
        } else {
          errorMessage = 'Both primary and fallback image generation failed.';
        }
      }
    } catch (imgError: any) {
      errorMessage = `Image generation failed: ${imgError.message || 'Unknown error.'}`;
      console.error(`Error for prompt "${prompt}":`, imgError);
    }

    const generatedImage: GeneratedImage | undefined = result ? {
      id: requestId,
      prompt: prompt,
      base64Data: result.base64Data,
      source: result.source,
      generationTimeMs: result.generationTimeMs, // Capture generation time
      error: errorMessage,
    } : undefined;

    // Update the request with final status, result, and clear the interval
    setImageRequests((prev) =>
      prev.map((req) => {
        if (req.id === requestId) {
          if (req.intervalId) {
            window.clearInterval(req.intervalId); // Clear the timer
          }
          return {
            ...req,
            status: currentStatus,
            imageResult: generatedImage,
            errorMessage: errorMessage,
            currentGenerationTimeMs: undefined, // Clear live counter
            intervalId: undefined, // Clear interval ID
            progress: 100, // Set to 100% on completion/failure
          };
        }
        return req;
      })
    );
  }, []); // No need for setImageRequests in dependencies as we use functional updates

  // Reusable function to process a list of image requests with a concurrency limit
  const processRequestsWithConcurrency = useCallback(async (requestsToProcess: ImageGenerationRequest[]) => {
    let activeGenerations = 0;
    let completedGenerations = 0;
    const totalGenerations = requestsToProcess.length;
    const queue = [...requestsToProcess]; // Clone the array for queue operations

    return new Promise<void>((resolve) => {
      const runNext = async () => {
        if (queue.length === 0 && activeGenerations === 0) {
          // All requests are processed, resolve the promise
          resolve();
          return;
        }

        while (queue.length > 0 && activeGenerations < MAX_CONCURRENT_GENERATIONS) {
          activeGenerations++;
          const request = queue.shift()!; // Get the next request from the queue

          // Update overall loading message
          setLoadingMessage(`Generating images (${completedGenerations} of ${totalGenerations} completed)...`);

          processSingleImageRequest(request).finally(() => {
            activeGenerations--;
            completedGenerations++;
            // Update loading message again after completion, before checking for next
            setLoadingMessage(`Generating images (${completedGenerations} of ${totalGenerations} completed)...`);
            runNext(); // Attempt to run the next task
          });
        }
      };
      runNext(); // Start the process
    });
  }, [processSingleImageRequest]);


  const generateBulkImages = useCallback(async (currentPrompts: string[], currentStyle: string, currentAspectRatio: AspectRatio, currentImageQuality: ImageQuality, currentImagesPerPrompt: number) => {
    setError(null);
    // Clear any active intervals for previous requests before clearing the array
    imageRequests.forEach(req => {
      if (req.intervalId) {
        window.clearInterval(req.intervalId);
      }
    });
    setImageRequests([]); // Clear previous results on new bulk generation
    setSelectedImageRequestIds([]); // Clear selection on new bulk generation

    if (!currentPrompts || currentPrompts.length === 0) {
      setError('No prompts available to generate images. Please provide valid input.');
      setIsLoading(false);
      setLoadingMessage('Generation failed.');
      return;
    }

    const allIndividualRequests: ImageGenerationRequest[] = [];
    let globalIndex = 0;
    for (const p of currentPrompts) {
      for (let i = 0; i < currentImagesPerPrompt; i++) {
        allIndividualRequests.push({
          id: `img-${globalIndex++}-${Date.now()}`, // Unique ID for each individual image request
          prompt: p,
          style: currentStyle,
          aspectRatio: currentAspectRatio,
          quality: currentImageQuality,
          status: 'pending',
          progress: 0, // Initialize progress
        });
      }
    }
    
    setImageRequests(allIndividualRequests); // Set all pending requests in state first

    // Process each image request concurrently using the new queue system
    await processRequestsWithConcurrency(allIndividualRequests);

    setIsLoading(false); // Only set to false after ALL images are done
    setLoadingMessage('Generation complete.'); // Final message
  }, [imageRequests, processRequestsWithConcurrency]); // imageRequests is a dependency for the .forEach loop at the start

  const handlePromptsLoaded = useCallback((loadedPrompts: string[], displayLabel: string | null) => {
    setFilePrompts(loadedPrompts);
    setFileInputDisplayLabel(displayLabel); // Update display label
  }, []);

  const handleFileCancelled = useCallback(() => {
    setFilePrompts([]);
    setFileInputDisplayLabel(null);
    setError(null);
  }, []);

  const handleScriptTextChange = useCallback((text: string) => {
    setScriptText(text);
  }, []);

  const handleSinglePromptTextChange = useCallback((prompt: string) => {
    setSinglePromptText(prompt);
  }, []);

  const handleStyleChange = useCallback((style: string) => {
    setSelectedStyle(style);
  }, []);

  const handleAspectRatioChange = useCallback((aspectRatio: AspectRatio) => {
    setSelectedAspectRatio(aspectRatio);
  }, []);

  const handleImageQualityChange = useCallback((quality: ImageQuality) => {
    setSelectedImageQuality(quality);
  }, []);

  // Fix: Changed 'onImageCountChange' to 'setImagesPerPrompt'
  const handleImagesPerPromptChange = useCallback((count: number) => {
    setImagesPerPrompt(count);
  }, []);

  const handleBatchNamingChange = useCallback((option: BatchNamingOption) => {
    setBatchNamingPreference(option);
  }, []);

  const handlePromptEnhancerToggle = useCallback((enabled: boolean) => {
    setIsPromptEnhancingEnabled(enabled);
  }, []);

  const handleGenerateClick = async () => {
    let promptsToGenerate: string[] = [];
    if (contentInputMode === 'file') {
      promptsToGenerate = filePrompts;
    } else if (contentInputMode === 'script') {
      promptsToGenerate = parseScriptToPrompts(scriptText);
    } else { // contentInputMode === 'single'
      if (singlePromptText.trim()) {
        promptsToGenerate = [singlePromptText.trim()];
      }
    }

    if (promptsToGenerate.length > 0) {
      setIsLoading(true); // Start overall loading
      setError(null);
      setLoadingMessage('Preparing prompts...');

      let finalPrompts = promptsToGenerate;

      if (isPromptEnhancingEnabled) {
        setIsEnhancingPrompts(true); // NEW: Indicate prompt enhancement is active
        setLoadingMessage('Enhancing prompts with AI...');
        try {
          // Use Promise.all to enhance prompts concurrently
          const enhancementPromises = promptsToGenerate.map(prompt => enhancePrompt(prompt));
          finalPrompts = await Promise.all(enhancementPromises);
          console.log("Prompts enhanced successfully.");
        } catch (err: any) {
          console.error("Prompt enhancement failed:", err);
          setError(`Failed to enhance prompts: ${err.message || "An unexpected error occurred."}`);
          setIsLoading(false); // Stop loading on enhancement failure
          setLoadingMessage('Prompt enhancement failed.');
          setIsEnhancingPrompts(false); // NEW: Reset enhancement state on failure
          return; // Stop if enhancement fails
        } finally {
          setIsEnhancingPrompts(false); // NEW: Reset enhancement state after completion
        }
      }

      setLoadingMessage('Generating images...'); // Update message for image generation phase
      try {
        await generateBulkImages(finalPrompts, selectedStyle, selectedAspectRatio, selectedImageQuality, imagesPerPrompt);
      } catch (err: any) {
        // Catch errors related to API key or service initialization (if not caught earlier)
        console.error("Generation setup failed:", err);
        setError(`Failed to start generation: ${err.message || "An unexpected error occurred."}`);
        setIsLoading(false); // Ensure loading state is reset
        setLoadingMessage('Generation failed.');
      }
    } else {
      setError('Please provide valid input (upload a file, enter a script, or type a single prompt) before generating images.');
      setIsLoading(false); // Ensure loading is off if no prompts
      setLoadingMessage('No prompts to generate.');
    }
  };

  const toggleViewMode = useCallback(() => {
    setViewMode((prev) => (prev === 'grid' ? 'list' : 'grid'));
  }, []);

  const handleSelectImageRequest = useCallback((id: string, isSelected: boolean) => {
    setSelectedImageRequestIds((prev) =>
      isSelected ? [...prev, id] : prev.filter((_id) => _id !== id)
    );
  }, []);

  const handleSelectAll = useCallback((isSelected: boolean) => {
    if (isSelected) {
      setSelectedImageRequestIds(imageRequests.map((req) => req.id));
    } else {
      setSelectedImageRequestIds([]);
    }
  }, [imageRequests]);

  const handleRegenerateSelected = useCallback(async () => {
    const selectedRequestsToRegenerate = imageRequests.filter(req => selectedImageRequestIds.includes(req.id));

    if (selectedRequestsToRegenerate.length === 0) {
      setError('Please select images to regenerate.');
      return;
    }

    setIsLoading(true); // Set loading for the batch regeneration
    setError(null);
    setLoadingMessage(`Regenerating selected images (0 of ${selectedRequestsToRegenerate.length} completed)...`);

    setSelectedImageRequestIds([]); // Clear selection after triggering regeneration

    // Prepare requests for regeneration, resetting status and imageResult
    const requestsForQueue: ImageGenerationRequest[] = selectedRequestsToRegenerate.map(request => ({
      ...request,
      status: 'pending', // Reset status for retry
      errorMessage: undefined,
      imageResult: undefined,
    }));

    // Process selected requests using the concurrency queue
    await processRequestsWithConcurrency(requestsForQueue);

    setIsLoading(false); // Only set to false after ALL selected images are regenerated
    setLoadingMessage('Regeneration complete.');
  }, [imageRequests, selectedImageRequestIds, processRequestsWithConcurrency]);

  const handleRetryImage = useCallback(async (requestId: string) => {
    const requestToRetry = imageRequests.find(req => req.id === requestId);
    if (!requestToRetry) {
      console.error('Request to retry not found:', requestId);
      setError('Failed to find image request to retry.');
      return;
    }

    // Ensure isLoading is true if not already set, for consistent UI feedback
    if (!isLoading) {
      setIsLoading(true); 
    }
    setError(null); // Clear global error, specific error will be on the card
    setLoadingMessage('Retrying image generation...');

    // The processSingleImageRequest will handle setting status to pending and starting a new timer
    // We can directly call processSingleImageRequest for a single retry as it doesn't need the queue
    await processSingleImageRequest({
        ...requestToRetry,
        status: 'pending', // Reset status for retry
        errorMessage: undefined,
        imageResult: undefined,
    });
    // This isLoading will be set to false after the single image is done, if no other images are loading.
    // If other images are still loading, isLoading should remain true.
    // A more robust solution might involve a global counter for active generations, but for a single retry,
    // this suffices and processRequestsWithConcurrency handles the bulk.
    const hasOtherPending = imageRequests.some(req => req.id !== requestId && req.status.startsWith('generating'));
    if (!hasOtherPending) {
      setIsLoading(false); // Only set to false if NO other images are currently generating
      setLoadingMessage('Retry complete.');
    } else {
      setLoadingMessage('Generation still in progress for other images.');
    }
  }, [imageRequests, isLoading, processSingleImageRequest]);


  const handleDownloadSelected = useCallback(() => {
    const imagesToDownload = imageRequests.filter(req =>
      selectedImageRequestIds.includes(req.id) && req.status === 'success' && req.imageResult
    ).map(req => req.imageResult!);

    if (imagesToDownload.length === 0) {
      setError('No successful images selected for download.');
      return;
    }

    imagesToDownload.forEach(image => {
      const link = document.createElement('a');
      link.href = image.base64Data;
      // Sanitize prompt for filename and add ID to ensure uniqueness
      const fileName = `${image.prompt.substring(0, 50).replace(/[^a-zA-Z0-9]/g, '_') || 'generated_image'}-${image.id}.jpeg`;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    });

    setSelectedImageRequestIds([]); // Clear selection after download
  }, [imageRequests, selectedImageRequestIds]);

  const handleDownloadSelectedAsZip = useCallback(async () => {
    const imagesToZip = imageRequests.filter(req =>
      selectedImageRequestIds.includes(req.id) && req.status === 'success' && req.imageResult
    ).map(req => req.imageResult!);

    if (imagesToZip.length === 0) {
      setError('No successful images selected for ZIP download.');
      return;
    }

    setIsDownloadingZip(true);
    setError(null);
    setLoadingMessage('Preparing ZIP file...');
    const zip = new JSZip();

    try {
      for (const image of imagesToZip) {
        // Remove data:image/jpeg;base64, prefix
        const base64Content = image.base64Data.split(',')[1];
        // Sanitize prompt for filename and add ID for uniqueness
        const fileName = `${image.prompt.substring(0, 50).replace(/[^a-zA-Z0-9]/g, '_') || 'generated_image'}-${image.id}.jpeg`;
        zip.file(fileName, base64Content, { base64: true });
      }

      const zipBlob = await zip.generateAsync({ type: "blob" });
      const downloadLink = document.createElement('a');
      downloadLink.href = URL.createObjectURL(zipBlob);

      let zipFileName: string;
      if (batchNamingPreference === BatchNamingOption.FIRST_PROMPT && imagesToZip.length > 0) {
        const firstPrompt = imagesToZip[0].prompt;
        const sanitizedPrompt = firstPrompt.substring(0, 50).replace(/[^a-zA-Z0-9]/g, '_') || 'batch';
        zipFileName = `${sanitizedPrompt}_batch.zip`;
      } else if (batchNamingPreference === BatchNamingOption.TIMESTAMP) {
        const now = new Date();
        const timestamp = `${now.getFullYear()}${(now.getMonth() + 1).toString().padStart(2, '0')}${now.getDate().toString().padStart(2, '0')}_${now.getHours().toString().padStart(2, '0')}${now.getMinutes().toString().padStart(2, '0')}${now.getSeconds().toString().padStart(2, '0')}`;
        zipFileName = `generated_images_${timestamp}.zip`;
      } else { // BatchNamingOption.GENERIC or any unhandled case, default to simple name
        zipFileName = 'generated_images.zip';
      }

      downloadLink.download = zipFileName;
      document.body.appendChild(downloadLink);
      downloadLink.click();
      document.body.removeChild(downloadLink); // Corrected: use downloadLink
      URL.revokeObjectURL(downloadLink.href); // Clean up the object URL

      setSelectedImageRequestIds([]); // Clear selection after download
    } catch (zipError: any) {
      console.error('Failed to create or download ZIP:', zipError);
      setError(`Failed to create or download ZIP file: ${zipError.message || 'Unknown error.'}`);
    } finally {
      setIsDownloadingZip(false);
      setLoadingMessage('ZIP download complete.');
    }
  }, [imageRequests, selectedImageRequestIds, batchNamingPreference]);

  const handleDeleteSelected = useCallback(() => {
    if (selectedImageRequestIds.length === 0) {
      setError('Please select images to delete.');
      return;
    }

    // Clear intervals for deleted requests
    imageRequests.filter(req => selectedImageRequestIds.includes(req.id)).forEach(req => {
      if (req.intervalId) {
        window.clearInterval(req.intervalId);
      }
    });

    setImageRequests(prev => prev.filter(req => !selectedImageRequestIds.includes(req.id)));
    // Fix: After deleting selected requests, clear the selection entirely.
    setSelectedImageRequestIds([]);
  }, [selectedImageRequestIds, imageRequests]);

  const handleCopyAllSuccessfulImages = useCallback(async () => {
    const successfulImages = imageRequests.filter(req =>
      req.status === 'success' && req.imageResult
    ).map(req => ({
      prompt: req.prompt,
      base64Data: req.imageResult!.base64Data,
    }));

    if (successfulImages.length === 0) {
      setError('No successful images to copy.');
      return;
    }

    try {
      await navigator.clipboard.writeText(JSON.stringify(successfulImages, null, 2));
      // Optionally provide user feedback
      alert('Copied all successful image data (JSON array) to clipboard!');
    } catch (err) {
      console.error('Failed to copy images: ', err);
      setError('Failed to copy image data to clipboard. Please try again.');
    }
  }, [imageRequests]);

  const handleCopyImage = useCallback(async (requestId: string) => {
    const request = imageRequests.find(req => req.id === requestId);
    if (request?.status === 'success' && request.imageResult) {
      try {
        // Remove the "data:image/jpeg;base64," prefix for raw base64 copy
        const rawBase64 = request.imageResult.base64Data.split(',')[1];
        await navigator.clipboard.writeText(rawBase64);
        alert('Copied raw Base64 image data to clipboard!');
      } catch (err) {
        console.error('Failed to copy image: ', err);
        setError('Failed to copy image data to clipboard. Please try again.');
      }
    } else {
      setError('Cannot copy image data for an unsuccessful generation.');
    }
  }, [imageRequests]);

  const handleDeleteImage = useCallback((requestId: string) => {
    setImageRequests(prev => prev.filter(req => {
      if (req.id === requestId && req.intervalId) {
        window.clearInterval(req.intervalId); // Clear interval for the deleted request
      }
      return req.id !== requestId;
    }));
    setSelectedImageRequestIds(prev => prev.filter(id => id !== requestId));
  }, []);

  const handleClearAll = useCallback(() => {
    // Clear any active intervals before clearing image requests
    imageRequests.forEach(req => {
      if (req.intervalId) {
        window.clearInterval(req.intervalId);
      }
    });
    setFilePrompts([]);
    setScriptText('');
    setSinglePromptText('');
    // Reset style, aspect ratio, and quality to their defaults
    setSelectedStyle(''); // Set to empty string which defaults to VisualStyle.DEFAULT in selector
    setSelectedAspectRatio(AspectRatio.ASPECT_RATIO_16_9);
    setSelectedImageQuality(ImageQuality.STANDARD);
    setImagesPerPrompt(1); // Reset images per prompt
    setImageRequests([]);
    setSelectedImageRequestIds([]);
    setError(null);
    setIsLoading(false); // Ensure loading state is reset
    setIsDownloadingZip(false); // Ensure ZIP download state is reset
    setPreviewImage(null); // Clear any active preview
    setBatchNamingPreference(BatchNamingOption.TIMESTAMP); // Reset batch naming preference
    setIsPromptEnhancingEnabled(false); // Reset prompt enhancer toggle
    setIsEnhancingPrompts(false); // NEW: Reset prompt enhancement active state
    setLoadingMessage('Generating...'); // Reset loading message
    setFileInputDisplayLabel(null); // Clear file input display label
  }, [imageRequests]);

  const handleImageClick = useCallback((image: GeneratedImage) => {
    setPreviewImage(image);
  }, []);


  const isGenerateButtonDisabled = isLoading || isDownloadingZip ||
    (contentInputMode === 'file' && filePrompts.length === 0) ||
    (contentInputMode === 'script' && scriptText.trim() === '') ||
    (contentInputMode === 'single' && singlePromptText.trim() === '');
  const isBatchActionButtonDisabled = isLoading || isDownloadingZip || selectedImageRequestIds.length === 0;

  const allImagesSelected = imageRequests.length > 0 && selectedImageRequestIds.length === imageRequests.length;

  return (
    <div className="container mx-auto p-4">
      <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-center text-blue-400 mb-8 font-rajdhani" style={{textShadow: '0 0 15px var(--neon-cyan), 0 0 25px var(--neon-blue)'}}>
        Bulk 4K Images Generator
      </h1>

      <InputModeToggle
        currentMode={contentInputMode}
        onModeChange={setContentInputMode}
        disabled={isLoading || isDownloadingZip}
      />

      <div className="mt-6 dark-glass-subpanel p-4">
        {contentInputMode === 'file' ? (
          <PromptsFileInput
            onPromptsLoaded={handlePromptsLoaded}
            isLoading={isLoading || isDownloadingZip}
            setError={setError}
            fileInputDisplayLabel={fileInputDisplayLabel} // Pass new state
            onFileCancelled={handleFileCancelled} // Pass new callback
          />
        ) : contentInputMode === 'script' ? (
          <ScriptInput
            scriptText={scriptText}
            setScriptText={handleScriptTextChange}
            isLoading={isLoading || isDownloadingZip}
          />
        ) : ( // contentInputMode === 'single'
          <SinglePromptInput
            singlePromptText={singlePromptText}
            setSinglePromptText={handleSinglePromptTextChange}
            isLoading={isLoading || isDownloadingZip}
          />
        )}
      </div>

      <StyleSelector
        selectedStyle={selectedStyle}
        onStyleChange={handleStyleChange}
        isLoading={isLoading || isDownloadingZip}
      />

      <AspectRatioSelector
        selectedAspectRatio={selectedAspectRatio}
        onAspectRatioChange={handleAspectRatioChange}
        isLoading={isLoading || isDownloadingZip}
      />

      <ImageQualitySelector
        selectedImageQuality={selectedImageQuality}
        onImageQualityChange={handleImageQualityChange}
        isLoading={isLoading || isDownloadingZip}
      />

      <ImageCountSelector
        selectedImageCount={imagesPerPrompt}
        onImageCountChange={handleImagesPerPromptChange}
        isLoading={isLoading || isDownloadingZip}
      />

      <BatchNamingSelector
        selectedBatchNaming={batchNamingPreference}
        onBatchNamingChange={handleBatchNamingChange}
        isLoading={isLoading || isDownloadingZip}
      />

      <PromptEnhancerToggle
        isEnabled={isPromptEnhancingEnabled}
        onToggle={handlePromptEnhancerToggle}
        disabled={isLoading || isDownloadingZip}
      />

       <button
        onClick={handleGenerateClick}
        disabled={isGenerateButtonDisabled}
        className={`w-full inline-flex justify-center mt-6 py-2 px-4 border border-transparent shadow-sm text-sm font-medium rounded-md text-white bg-blue-800 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed neon-glow-button ${isLoading && !isDownloadingZip ? 'is-loading-button' : ''}`
        }
        aria-label="Generate images from uploaded prompts"
      >
        {(isLoading && !isDownloadingZip) ? loadingMessage : 'Generate Images'}
      </button>


      {error && (
        <div className="bg-red-950 border border-red-700 text-red-300 px-4 py-3 rounded relative mt-4 error-card" role="alert">
          <strong className="font-bold">Error! </strong>
          <span className="block sm:inline">{error}</span>
        </div>
      )}

      {isLoading && !isDownloadingZip && <LoadingSpinner message={loadingMessage} />}

      {imageRequests.length > 0 && (
        <div className="mt-6 p-4 dark-glass-subpanel flex flex-wrap gap-2 justify-center">
          <button
            onClick={handleRegenerateSelected}
            disabled={isBatchActionButtonDisabled}
            className="px-4 py-2 text-sm font-medium rounded-md text-white bg-green-800 disabled:opacity-50 disabled:cursor-not-allowed neon-glow-button"
            aria-label="Regenerate selected images"
          >
            Regenerate Selected ({selectedImageRequestIds.length})
          </button>
          <button
            onClick={handleDownloadSelected}
            disabled={isBatchActionButtonDisabled}
            className="px-4 py-2 text-sm font-medium rounded-md text-white bg-purple-800 disabled:opacity-50 disabled:cursor-not-allowed neon-glow-button"
            aria-label="Download selected images"
          >
            Download Selected ({selectedImageRequestIds.length})
          </button>
          <button
            onClick={handleDownloadSelectedAsZip}
            disabled={isBatchActionButtonDisabled}
            className="px-4 py-2 text-sm font-medium rounded-md text-white bg-pink-800 disabled:opacity-50 disabled:cursor-not-allowed neon-glow-button"
            aria-label="Download selected images as ZIP"
          >
            {isDownloadingZip ? loadingMessage : `Download Selected as ZIP (${selectedImageRequestIds.length})`}
          </button>
          <button
            onClick={handleCopyAllSuccessfulImages}
            disabled={isLoading || isDownloadingZip}
            className="px-4 py-2 text-sm font-medium rounded-md text-white bg-cyan-800 disabled:opacity-50 disabled:cursor-not-allowed neon-glow-button pulse-glow-button"
            aria-label="Copy all successful images data to clipboard"
          >
            Copy All Successful
          </button>
          <button
            onClick={handleDeleteSelected}
            disabled={isBatchActionButtonDisabled}
            className="px-4 py-2 text-sm font-medium rounded-md text-white bg-red-800 disabled:opacity-50 disabled:cursor-not-allowed neon-glow-button"
            aria-label="Delete selected images"
          >
            Delete Selected ({selectedImageRequestIds.length})
          </button>
          <button
            onClick={handleClearAll}
            disabled={isLoading || isDownloadingZip}
            className="px-4 py-2 text-sm font-medium rounded-md text-white bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed neon-glow-button"
            aria-label="Clear all inputs and generated images"
          >
            Clear All
          </button>
        </div>
      )}

      <ImageDisplay
        imageRequests={imageRequests}
        viewMode={viewMode}
        onToggleViewMode={toggleViewMode}
        selectedImageRequestIds={selectedImageRequestIds}
        onSelectImageRequest={handleSelectImageRequest}
        onSelectAll={handleSelectAll}
        allSelected={allImagesSelected}
        hasImages={imageRequests.length > 0}
        onRetryImage={handleRetryImage}
        onCopyImage={handleCopyImage}
        onDeleteImage={handleDeleteImage}
        onRegenerateImage={handleRetryImage} /* Using handleRetryImage for individual regenerate */
        onImageClick={handleImageClick}
      />

      {previewImage && (
        <ImagePreviewModal
          image={previewImage}
          onClose={() => setPreviewImage(null)}
          onCopyImage={handleCopyImage} // Pass copy handler
          onRegenerateImage={handleRetryImage} // Pass regenerate handler
          isLoadingApp={isLoading} // Pass loading state to disable buttons
        />
      )}
    </div>
  );
}

export default App;