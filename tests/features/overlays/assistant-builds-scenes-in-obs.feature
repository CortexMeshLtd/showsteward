Feature: An AI assistant builds scenes in OBS

  Background:
    Given OBS has the scenes:
      | scene      | sources      |
      | Live Scene | Webcam, Logo |
    And the scene on air is "Live Scene"
    And my assistant is connected, and may:
      | permission   |
      | Look         |
      | Set up       |
      | Build in OBS |

  @core @72/three-scenes-built
  Scenario: Three scenes with everything I asked for, once I allow it
    Given OBS's transition is "Fade"
    And I have the file "C:\Pictures\soon.png"
    When my assistant asks to "Build in OBS", with:
      | scene    | sources                                            | overlay | transition |
      | Starting | picture C:\Pictures\soon.png, text "Starting soon" | yes     | Swipe      |
      | Live     | game capture, webcam, microphone                   | yes     |            |
      | Ending   | text "Thanks for watching"                         | yes     |            |
    Then I am asked:
      | question                                                                          | why                                                                           |
      | Build 3 scenes in OBS: "Starting", "Live", "Ending"; showing C:\Pictures\soon.png | It changes scenes of yours in OBS, or puts files or web pages on your stream. |
    And nothing changes in OBS
    When I answer "Allow"
    Then OBS has the scenes:
      | scene      | sources, from the top                                       |
      | Live Scene | Webcam, Logo                                                |
      | Starting   | ShowSteward Overlay: Main, text "Starting soon", picture    |
      | Live       | ShowSteward Overlay: Main, microphone, webcam, game capture |
      | Ending     | ShowSteward Overlay: Main, text "Thanks for watching"       |
    And the source "Picture" in OBS has:
      | what | is               |
      | Size | the whole canvas |
    And OBS's transition is "Swipe"
    And the scene "Live Scene" is as I left it
    And I am not asked anything

  @core @overlays/build-not-allowed @72/own-scene-asks
  Scenario Outline: Nothing is built or changed when I say no
    Given I have the file "C:\Pictures\soon.png"
    When my assistant asks to '<request>'
    Then I am asked '<question>'
    When I answer "Not now"
    Then nothing changes in OBS
    And my assistant is told:
      | words                                                         |
      | The streamer chose "Not now" on their PC, so it was not done. |

    Examples:
      | request                                                          | question                                                                          |
      | Build "Starting", "Live" and "Ending" with C:\Pictures\soon.png  | Build 3 scenes in OBS: "Starting", "Live", "Ending"; showing C:\Pictures\soon.png |
      | Add the words "Hello" to "Live Scene"                            | Build in OBS; adding to your own scene "Live Scene"                               |
      | Move "Webcam" in "Live Scene"                                    | Change "Webcam" in your scene "Live Scene" in OBS                                 |

  @screen @72/offers-three-scenes @72/see-what-was-made @72/remove-names-changes
  Scenario: Building scenes is offered, and I see what was made and what I have changed since
    Given my assistant made these in OBS:
      | scene    | sources                                   |
      | Starting | overlay, text, picture                    |
      | Live     | overlay, microphone, webcam, game capture |
      | Ending   | overlay, text, picture                    |
    And I added the source "My notes" to the scene "Starting"
    When I open the AI assistants page
    Then "Things you can ask for" says "Set up three scenes in OBS: starting, live and ending."
    And the AI assistants page lists:
      | line                                          | note                 | buttons                    |
      | Built 3 scenes in OBS: Starting, Live, Ending | 3 scenes, 10 sources | See what was made and Undo |
    When I press "See what was made"
    Then the OBS page opens
    And the page says "3 scenes · 10 sources"
    And the page says "Only things ShowSteward created are listed here and can be removed here."
    And the list "Made by ShowSteward" has:
      | scene    | in it                                     | made by      | when  |
      | Starting | overlay, text, picture                    | My assistant | today |
      | Live     | overlay, microphone, webcam, game capture | My assistant | today |
      | Ending   | overlay, text, picture                    | My assistant | today |
    When I press "Remove" on "Starting"
    Then I am asked "Starting has changed since ShowSteward made it"
    And the page says '"My notes" was added to "Starting".'
    And the page says '"My notes" is in no other scene now, so the scene is kept with it in; the rest of what ShowSteward made goes.'
    And I can press:
      | button        |
      | Keep it       |
      | Remove anyway |
    And the page says "3 scenes · 10 sources"

  @core @overlays/nothing-built-when-something-is-wrong
  Scenario Outline: One thing wrong means nothing is built
    Given OBS has the transitions "Cut", "Fade" and "Swipe"
    And OBS has the microphone "Mic/Aux"
    When my assistant asks to "Build in OBS", with:
      | scene   | with         |
      | <first> | <what>       |
      | Second  | text "Hello" |
      | Live    | text "Hello" |
    Then my assistant is told:
      | words |
      | <why> |
    And nothing changes in OBS

    Examples:
      | first   | what                           | why                                                                                  |
      | First   | picture C:\Pictures\soon.png   | There is no file at C:\Pictures\soon.png.                                            |
      | First   | my source "Old cam"            | OBS has no source called "Old cam".                                                  |
      | Mic/Aux | a webcam                       | "Mic/Aux" is already the name of a source in OBS. Choose another name for the scene. |
      | Live    | a webcam                       | The scene "Live" is in the list twice.                                               |
      | First   | two overlay layouts            | The scene "First" can show one overlay layout only.                                  |
      | First   | the overlay layout "Nope"      | There is no overlay layout called "Nope".                                            |
      | First   | the transition "Stinger"       | OBS has no transition called "Stinger". It has "Cut", "Fade", "Swipe".               |

  # I am asked first, for the microphone: there is one, so viewers would hear it.
  @core @72/two-webcams-choice
  Scenario: Two webcams, and I say which one
    Given OBS finds these on my computer:
      | webcams                          | microphones   |
      | Logitech C920 and Elgato Facecam | Default, Rode |
    When my assistant asks to "Build in OBS", with:
      | scene | sources            |
      | Live  | webcam, microphone |
    And I answer "Allow"
    Then the source "Webcam 2" is hidden in the scene "Live"
    And the source "Microphone" isn't hidden in the scene "Live"
    And my assistant is told to ask me about:
      | what   | which                           |
      | webcam | Logitech C920 or Elgato Facecam |
    When my assistant asks to 'Use "Elgato Facecam" for "Webcam 2" in OBS'
    And I answer "Not now"
    Then the source "Webcam 2" is hidden in the scene "Live"
    When my assistant asks to 'Use "Elgato Facecam" for "Webcam 2" in OBS'
    And I answer "Allow"
    Then the source "Webcam 2" isn't hidden in the scene "Live"
    And the source "Webcam 2" in OBS has:
      | what   | is             |
      | Device | Elgato Facecam |

  @core @overlays/webcam-not-there
  Scenario: There is no webcam
    Given OBS finds these on my computer:
      | webcams |
      | none    |
    When my assistant asks to "Build in OBS", with:
      | scene | sources |
      | Live  | webcam  |
    Then the source "Webcam 2" is hidden in the scene "Live"
    And my assistant is told "OBS found no webcam on this computer, so it was left hidden."

  # I am asked first: the webcam it names may have a microphone.
  @core @overlays/webcam-of-another-name
  Scenario: The webcam it asks for isn't there
    Given OBS finds these on my computer:
      | webcams       |
      | Logitech C920 |
    When my assistant asks to "Build in OBS", with:
      | scene | sources          |
      | Live  | webcam "Old cam" |
    And I answer "Allow"
    Then the source "Webcam 2" is hidden in the scene "Live"
    And my assistant is told 'Left hidden until its device is chosen: "Webcam 2".'

  @core @overlays/my-silent-microphone
  Scenario: The question says when viewers will hear a microphone
    Given OBS has the microphone "Microphone"
    And viewers can't hear "Microphone"
    When my assistant asks to "Build in OBS", with:
      | scene | sources    |
      | Live  | Microphone |
    Then I am asked:
      | question                     | why                                                                                        |
      | Build 1 scene in OBS: "Live" | Viewers will hear the microphone "Microphone" in the scene "Live", where it is silent now. |

  @core @overlays/own-scene-changed-when-allowed
  Scenario: What was added to my own scene is all that can be removed, and has a name of its own
    When my assistant asks to "Build in OBS", with:
      | scene      | sources              |
      | Live Scene | webcam, text "Hello" |
    And I answer "Allow"
    Then OBS has the scenes:
      | scene      | sources, from the top         |
      | Live Scene | text "Hello", Webcam 2, Webcam, Logo |
    And the list "Made by ShowSteward" has:
      | scene      | in it           |
      | Live Scene | Webcam 2, "Hello" text |
    And the source "Webcam" is as I left it
    When I remove what ShowSteward made in "Live Scene"
    Then OBS has the scenes:
      | scene      | sources, from the top |
      | Live Scene | Webcam, Logo          |
    And the source "Webcam" is as I left it

  @core @overlays/assistant-obs-change-undone
  Scenario: Undo what an assistant changed in OBS
    Given OBS's transition is "Fade"
    And OBS finds these on my computer:
      | webcams                          |
      | Logitech C920 and Elgato Facecam |
    And my assistant made these in OBS:
      | scene | sources  |
      | Live  | Webcam 2 |
    And my assistant did these in OBS, and I allowed them:
      | line                                         |
      | Arranged "Logo" in "Live Scene" in OBS       |
      | Set the OBS transition to "Swipe"            |
      | Chose "Elgato Facecam" for "Webcam 2" in OBS |
    When I undo 'Arranged "Logo" in "Live Scene" in OBS'
    Then the source "Logo" is as I left it
    When I undo 'Set the OBS transition to "Swipe"'
    Then OBS's transition is "Fade"
    When I undo 'Chose "Elgato Facecam" for "Webcam 2" in OBS'
    Then the source "Webcam 2" is hidden in the scene "Live"

  @core @overlays/assistant-obs-undo-leaves-mine
  Scenario: Undo leaves a source I have moved since
    Given my assistant did these in OBS, and I allowed them:
      | line                                   |
      | Arranged "Logo" in "Live Scene" in OBS |
    And I moved the source "Logo" in OBS
    When I undo 'Arranged "Logo" in "Live Scene" in OBS'
    Then the source "Logo" is as I left it
    And I am told '"Logo" has been moved since, so it was left where it is.'

  @core @overlays/building-while-live-asks
  Scenario: While I am live, every change in OBS asks first
    Given I am not live
    When my assistant asks to "Build in OBS", with:
      | scene | sources      |
      | One   | text "Hello" |
    Then I am not asked anything
    And OBS has the scenes:
      | scene      | sources, from the top |
      | Live Scene | Webcam, Logo          |
      | One        | text "Hello"          |
    When my stream starts
    And my assistant asks to "Build in OBS", with:
      | scene | sources      |
      | Two   | text "Hello" |
    Then I am asked:
      | question                    | why                                            |
      | Build 1 scene in OBS: "Two" | You are live, so viewers would see OBS change. |
    And nothing changes in OBS

  @core @overlays/build-with-obs-closed
  Scenario: OBS is closed
    When OBS closes
    And my assistant asks to "Build in OBS", with:
      | scene | sources      |
      | One   | text "Hello" |
    Then my assistant is told:
      | words                       |
      | Nothing was changed in OBS. |
    And the list "Made by ShowSteward" is empty

  @by-hand @to-build @72/live-asks-first @72/real-obs-and-devices
  Scenario: Building in my real OBS while I stream
    Given I am live
    When my assistant asks to "Build in OBS", with:
      | scene    | sources                          |
      | Starting | text "Starting soon"             |
      | Live     | game capture, webcam, microphone |
      | Ending   | text "Thanks for watching"       |
    Then I am asked:
      | question                                            | why                                            |
      | Build 3 scenes in OBS: "Starting", "Live", "Ending" | You are live, so viewers would see OBS change. |
    When I answer "Allow"
    And I run a game and look at each scene in OBS
    Then every scene looks right in OBS's preview
    And the webcam shows me, the microphone hears me and the game capture shows the game
    When I undo "Built 3 scenes in OBS: Starting, Live, Ending"
    Then the scene "Live Scene" is as I left it
