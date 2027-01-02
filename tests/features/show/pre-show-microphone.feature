Feature: The pre-show check listens to my microphone

  Rule: Whether viewers can hear it

    @core @show/microphone-viewers-cannot-hear @show/microphone-not-in-this-scene
    Scenario Outline: A microphone viewers can't hear is said before it even listens
      Given my microphone in OBS is "<how it is>"
      When I start the pre-show check
      Then the pre-show check says:
        | line   | colour   | button   |
        | <line> | <colour> | <button> |

      Examples:
        | how it is                    | line                                              | colour | button       |
        | turned right down            | Your microphone is turned right down in OBS       | red    | Listen again |
        | set to Monitor Only          | Only you hear your microphone                     | red    | Listen again |
        | not there at all             | OBS has no microphone                             | red    |              |
        | not the one I chose any more | Your microphone isn't in OBS                      | red    | Choose       |
        | only in another scene        | Your microphone isn't in the scene that is on now | amber  | Try again    |

    @core @show/show-unmutes-the-microphone
    Scenario: A microphone my show unmutes isn't called muted
      Given the source "Mic/Aux" is muted in OBS
      And the part "Starting soon" does:
        | what         | is            |
        | Switch scene | Starting soon |
        | Unmute       | Mic/Aux       |
      And my microphone picks up "my voice"
      When I run the pre-show check
      Then the pre-show check says "Your microphone works"
      And the source "Mic/Aux" is muted in OBS

  Rule: What it hears

    @core @53/silence-noise-quiet-voice @show/push-to-talk
    Scenario Outline: It says within 5 seconds what it heard, and never that the microphone is broken
      Given my microphone picks up "<what>"
      When I start the pre-show check
      And 5 seconds pass
      Then the pre-show check says:
        | line   | why   |
        | <line> | <why> |

      Examples:
        | what                                       | line                           | why                                                                                                   |
        | my voice                                   | Your microphone works          | Mic/Aux. OBS hears you.                                                                               |
        | my voice, quietly                          | Your microphone works          | Mic/Aux. OBS hears you.                                                                               |
        | my voice, quietly over a fan               | Your microphone works          | Mic/Aux. OBS hears you.                                                                               |
        | nothing                                    | We heard nothing               | Mic/Aux. If you did say something, look at its plug, its own mute button and its filters in OBS.      |
        | a fan                                      | We only heard background noise | Mic/Aux. Say something a little louder, or closer to it.                                              |
        | typing and knocks on the desk              | We only heard background noise | Mic/Aux. Say something a little louder, or closer to it.                                              |
        | my voice, without the key for push to talk | We heard nothing               | Mic/Aux. OBS hears you, but sends nothing on. If you use push to talk, hold its key and listen again. |

    @core @show/finds-my-microphone @show/listen-again @show/microphone-renamed-in-obs
    Scenario: It finds my microphone, listens again, asks when there are two, and follows a new name
      Given my microphone picks up "nothing"
      When I run the pre-show check
      Then the pre-show check says "We heard nothing"
      When my microphone picks up "my voice, quietly"
      And I press "Listen again"
      Then the pre-show check says "Your microphone works"
      When OBS gets a second microphone "Headset", and neither is its own default
      And I run the pre-show check
      Then the pre-show check says "Which microphone is yours?"
      When I choose "Mic/Aux" for "Microphone"
      And I run the pre-show check
      Then the pre-show check says "Your microphone works"
      When I rename the source "Mic/Aux" to "Blue Yeti" in OBS
      And I run the pre-show check
      Then the pre-show check says "Your microphone works"
      And "Microphone" is set to "Blue Yeti"

  Rule: The meter in the Studio

    @screen @53/microphone-with-meter @show/meter-says-muted @show/meter-comes-back-with-obs
    Scenario: The meter follows the microphone I choose, a mute, and OBS closing
      Given OBS has the microphones:
        | name    |
        | Mic/Aux |
        | Headset |
      And I am on the Pre-show check page
      When I choose "Headset" for "Your microphone in OBS"
      And 2 seconds pass
      Then the page says "OBS sends nothing for Headset. Is it in the scene you are on?"
      When my microphone picks up "my voice"
      Then the bar moves with my voice
      And the page says "OBS hears you"
      When the source "Headset" is muted in OBS
      Then the page says "Headset is muted in OBS"
      And I can press "Unmute"
      When OBS closes
      Then the page says "OBS isn't connected, so there is nothing to hear."
      When OBS opens
      And the source "Headset" isn't muted in OBS
      Then the bar moves with my voice

  Rule: For real

    @by-hand @to-build @show/my-own-voice @53/monitoring-and-push-to-talk
    Scenario: My own voice in my own room, with my real OBS
      Given everything in my room is on, as when I stream
      When I run the check once silent, once talking quietly and once as I do on stream
      Then the first says it didn't hear a voice, and the other two that my microphone works
      When I set my microphone to "Monitor Only" in OBS and check again
      Then it says that only I hear it
      When I set it back, turn on push to talk, and check while I hold the key and talk
      Then it says "Your microphone works"
