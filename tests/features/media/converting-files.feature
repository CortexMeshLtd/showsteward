Feature: Files are made ready for OBS

  @core @15/sound-converted-or-ready
  Scenario Outline: A sound or a picture is converted only when it has to be
    Given I have the file "<file>", with:
      | what   | is     |
      | Really | <what> |
    When I add the file "<file>"
    Then the file "<file>" is added
    And I am told "<words>"

    Examples:
      | file        | what            | words                                                                                              |
      | scream.wav  | a WAV           | Ready to use.                                                                                      |
      | scream.flac | a FLAC          | Converted FLAC to OGG so OBS can play it.                                                          |
      | card.png    | a PNG           | No changes needed.                                                                                 |
      | dance.gif   | an animated GIF | Converted GIF to a short video. That lets it start on time, pause, and use far less memory in OBS. |

  @core @15/video-converted-with-sizes
  Scenario Outline: A video is made ready for OBS, and stays as it should look
    Given I have the file "<file>", with:
      | what   | is       |
      | <what> | <before> |
    When I add the file "<file>"
    Then I am told "<words>"
    And I am told how big the file "<file>" was and how big it is now
    And the file "<file>" has:
      | what   | is      |
      | <what> | <after> |

    Examples:
      | file     | what       | before                    | after        | words                                                                   |
      | raid.mp4 | Picture    | 3840 by 2160              | 1920 by 1080 | Scaled this 4K video to 1080p to keep OBS smooth, and saved it as WebM. |
      | clip.mov | Format     | a MOV of 48 MB            | WebM         | Converted MOV to WebM so OBS can play it.                               |
      | clip.mov | Background | see-through               | see-through  | Converted MOV to WebM so the transparent background works.              |
      | clip.mov | Filmed     | on my phone, held upright | upright      | Converted MOV to WebM so OBS can play it.                               |

  @core @15/cancel-while-converting
  Scenario: I change my mind about two of them, and the others carry on
    When I add these files:
      | name            | kind |
      | clip.mov        | MOV  |
      | second.mov      | MOV  |
      | Pink card.png   | PNG  |
      | Goat scream.wav | WAV  |
    Then the file "clip.mov" is being converted
    When I stop adding the file "second.mov"
    Then I am told "Cancelled. Nothing was added."
    When I stop adding the file "clip.mov"
    Then I am told "Cancelled. Nothing was added."
    And my files are:
      | name            |
      | Goat scream.wav |
      | Pink card.png   |

  @core @media/cancelled-just-too-late
  Scenario: I stop it just too late
    Given the file "clip.mov" is being converted
    When the file "clip.mov" is ready at the moment I stop adding it
    Then I am told "This file was added just before you pressed Cancel. If you don't want it, remove it from Your files, on Themes."
    And the file "clip.mov" is added

  @core @media/videos-wait-while-live @33/video-waits-for-stream-end
  Scenario: While I am live, videos wait for my stream to end
    Given "Wait to convert videos while I am live" is on
    And the file "clip.mov" is being converted
    When my stream starts
    Then the file "clip.mov" waits for my stream to end
    When I add these files:
      | name          | kind |
      | second.mov    | MOV  |
      | Pink card.png | PNG  |
    Then the file "Pink card.png" is added
    And I am told "This video will be converted when your stream ends, so the stream keeps all of the computer's power."
    And the file "second.mov" waits for my stream to end
    When my stream ends
    Then the file "clip.mov" is added
    And the file "second.mov" is added

  @core @media/convert-while-live
  Scenario: I would rather have it now
    Given I am live
    When I turn off "Wait to convert videos while I am live"
    And I add the file "clip.mov"
    Then the file "clip.mov" is added
    And I am live
    When ShowSteward restarts
    Then "Wait to convert videos while I am live" is off

  @core @media/waiting-video-let-go
  Scenario: I turn the waiting off while a video waits
    Given I am live
    And the file "clip.mov" waits for my stream to end
    When I turn off "Wait to convert videos while I am live"
    Then the file "clip.mov" is added
    And I am live

  @screen @media/nothing-to-convert-with
  Scenario: This computer can't convert files
    Given this computer can't convert files
    When I open the Add files page
    Then the page says "Files cannot be converted on this computer"

  @core @media/still-added-with-nothing-to-convert
  Scenario: What OBS can already play is still added
    Given this computer can't convert files
    When I add the file "Pink card.png"
    Then the file "Pink card.png" is added
    When I add the file "clip.mov"
    Then the file "clip.mov" isn't added
    And I am told "MOV videos cannot be added yet. Export it as MP4 (H.264) or WebM, then add that."
